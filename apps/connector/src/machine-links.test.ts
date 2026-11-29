import { EventEmitter } from "node:events";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  MachineLinks,
  isOlderVersion,
  linkTarget,
  type MachineLinkDependencies,
  type MachineLinkEvent,
} from "./machine-links.js";
import type { RunSsh, SshFailure } from "./remote-install.js";
import { sshLinkArgs } from "./ssh.js";

const SERVER = "https://chat.example.com";
/** Unlike any wait between attempts, so the two can be told apart. */
const SETTLE_MS = 7;

/** Polls quickly: everything these tests wait for is a few microtasks away. */
const until = (check: () => void) => vi.waitFor(check, { interval: 2 });

type Installed = {
  version: string;
  connectorId: string | null;
  linked: boolean;
  linkPort: number | null;
  /** A release from before links answers without the link fields. */
  beforeLinks?: boolean;
  /** Registered to start on the machine, as a server's own connector is. */
  service?: boolean;
};

class FakeLink extends EventEmitter {
  readonly stderr = new EventEmitter();
  exitCode: number | null = null;
  readonly signals: Array<NodeJS.Signals | number | undefined> = [];

  constructor(readonly args: string[]) {
    super();
  }

  kill(signal?: NodeJS.Signals | number): boolean {
    this.signals.push(signal);
    this.exit();
    return true;
  }

  /** The `ssh` process ends, as it does when the connection drops. */
  exit(stderr = ""): void {
    if (this.exitCode !== null) return;
    if (stderr) this.stderr.emit("data", stderr);
    this.exitCode = 255;
    this.emit("exit", 255, null);
  }

  get remotePort(): number {
    const forward = this.args[this.args.indexOf("-R") + 1]!;
    return Number(forward.split(":")[1]);
  }
}

type Wait = { ms: number; signal: AbortSignal; finish: () => void };

/**
 * One SSH machine as the links see it: what `ssh` answers, the link processes
 * started towards it, and every wait, each ended by the test or by its signal.
 */
function machine(installed: Installed | null = null) {
  const state = {
    installed,
    /** Thrown by the next probes instead of an answer. */
    unreachable: null as SshFailure | null,
    upgradeFailure: null as SshFailure | null,
    installFailures: [] as SshFailure[],
    uninstallFailure: null as SshFailure | null,
  };
  const commands: Array<{ kind: string; args: string[]; command: string; stdin?: string }> = [];
  const links: FakeLink[] = [];
  const waits: Wait[] = [];
  const events: MachineLinkEvent[] = [];

  const run: RunSsh = async (args, options) => {
    const command = args.at(-1)!;
    const record = (kind: string) =>
      commands.push({ kind, args, command, stdin: options?.stdin });
    if (command.includes("link-status")) {
      record("probe");
      if (state.unreachable) throw state.unreachable;
      if (!state.installed) return "{}\n";
      const { beforeLinks, service, ...probe } = state.installed;
      return `${service ? "service=1\n" : ""}${JSON.stringify(
        beforeLinks
          ? { version: probe.version, connectorId: probe.connectorId ?? "" }
          : probe,
      )}\n`;
    }
    if (command.includes("--upgrade")) {
      record("upgrade");
      if (state.upgradeFailure) throw state.upgradeFailure;
      state.installed = { ...state.installed!, version: "0.23.0" };
      return "";
    }
    if (command.includes("--pair-code")) {
      record("install");
      const failure = state.installFailures.shift();
      if (failure) throw failure;
      return "";
    }
    if (command.includes("link-port --port")) {
      record("port");
      state.installed = {
        ...state.installed!,
        linkPort: Number(/link-port --port (\d+)/u.exec(command)![1]),
      };
      return "";
    }
    if (command.includes("uninstall")) {
      record("uninstall");
      if (state.uninstallFailure) throw state.uninstallFailure;
      state.installed = null;
      return "";
    }
    throw new Error(`Unexpected remote command: ${command}`);
  };

  const machineLinks = new MachineLinks(SERVER, (event) => events.push(event), {
    run,
    spawnLink: (args) => {
      const link = new FakeLink(args);
      links.push(link);
      // Only the few parts of a child process the links use are stood in for.
      return link as unknown as ReturnType<MachineLinkDependencies["spawnLink"]>;
    },
    environment: {},
    version: "0.23.0",
    settleMs: SETTLE_MS,
    sleep: (ms, signal) =>
      new Promise<void>((resolve) => {
        waits.push({ ms, signal, finish: resolve });
        if (signal.aborted) resolve();
        else signal.addEventListener("abort", () => resolve(), { once: true });
      }),
  });

  const at = async <T>(list: T[], index: number): Promise<T> => {
    await until(() => expect(list.length).toBeGreaterThan(index));
    return list[index]!;
  };
  return {
    state,
    commands,
    links,
    waits,
    events,
    machineLinks,
    kinds: () => commands.map((command) => command.kind),
    link: (index: number) => at(links, index),
    wait: (index: number) => at(waits, index),
    /** Lets the newest link live past the time a refused forward would take. */
    async settle(index: number) {
      const wait = await at(waits, index);
      expect(wait.ms).toBe(SETTLE_MS);
      wait.finish();
    },
    states: () => events.map((event) => event.state),
  };
}

const linked: Installed = {
  version: "0.23.0",
  connectorId: "connector-laptop",
  linked: true,
  linkPort: 23_456,
};

const stops: Array<() => Promise<void>> = [];
function track<T extends { machineLinks: MachineLinks }>(value: T): T {
  stops.push(() => value.machineLinks.stop());
  return value;
}

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
  vi.restoreAllMocks();
});

describe("where a link leads", () => {
  it("is the server as the installing connector reaches it", () => {
    expect(linkTarget("https://chat.example.com")).toEqual({
      host: "chat.example.com",
      port: 443,
    });
    expect(linkTarget("http://chat.example.com/base")).toEqual({
      host: "chat.example.com",
      port: 80,
    });
    expect(linkTarget("http://127.0.0.1:4718")).toEqual({
      host: "127.0.0.1",
      port: 4718,
    });
    expect(linkTarget("https://chat.example.com:8443")).toEqual({
      host: "chat.example.com",
      port: 8443,
    });
  });
});

describe("comparing connector versions", () => {
  it("orders releases by number, not by text", () => {
    expect(isOlderVersion("0.22.9", "0.23.0")).toBe(true);
    expect(isOlderVersion("0.9.0", "0.10.0")).toBe(true);
    expect(isOlderVersion("0.23.0", "1.0.0")).toBe(true);
    expect(isOlderVersion("0.23.0", "0.23.0")).toBe(false);
    expect(isOlderVersion("0.23.1", "0.23.0")).toBe(false);
    expect(isOlderVersion("1.0.0", "0.99.99")).toBe(false);
  });

  it("never calls a version it cannot read older", () => {
    expect(isOlderVersion("", "0.23.0")).toBe(false);
    expect(isOlderVersion("dev", "0.23.0")).toBe(false);
    expect(isOlderVersion("0.22.0", "next")).toBe(false);
  });
});

describe("giving an SSH machine a connector", () => {
  const request = {
    type: "link_machine" as const,
    sshAlias: "laptop",
    pairCode: "ocp_pair.secret",
    name: "yash's laptop",
  };

  it("leaves a connector the machine already has exactly as it is", async () => {
    // Older than this connector, and not linked: still not touched.
    const laptop = track(
      machine({
        version: "0.21.0",
        connectorId: "connector-own",
        linked: false,
        linkPort: null,
      }),
    );

    await expect(laptop.machineLinks.link(request)).resolves.toEqual({
      existing: { connectorId: "connector-own" },
    });
    expect(laptop.kinds()).toEqual(["probe"]);
  });

  it("recognizes a paired connector from a release before links", async () => {
    const laptop = track(
      machine({
        version: "0.20.0",
        connectorId: "connector-old",
        linked: false,
        linkPort: null,
        beforeLinks: true,
      }),
    );

    await expect(laptop.machineLinks.link(request)).resolves.toEqual({
      existing: { connectorId: "connector-old" },
    });
    expect(laptop.kinds()).toEqual(["probe"]);
  });

  it("installs and pairs through a forwarded port when the machine has none", async () => {
    const laptop = track(machine());

    await expect(laptop.machineLinks.link(request)).resolves.toEqual({
      installed: true,
    });

    expect(laptop.kinds()).toEqual(["probe", "install"]);
    const install = laptop.commands[1]!;
    const forward = install.args[install.args.indexOf("-R") + 1]!;
    const port = Number(/^127\.0\.0\.1:(\d+):chat\.example\.com:443$/u.exec(forward)?.[1]);
    expect(port).toBeGreaterThanOrEqual(20_000);
    expect(port).toBeLessThan(60_000);
    // The pairing request needs the forward, so no forward means no install.
    expect(install.args).toEqual(
      expect.arrayContaining(["-o", "ExitOnForwardFailure=yes", "-o", "BatchMode=yes"]),
    );
    expect(install.args.indexOf("-R")).toBeLessThan(install.args.indexOf("laptop"));
    expect(install.args.at(-2)).toBe("laptop");
    // The connector is told the same port it is reached through.
    expect(install.command).toContain(`--link-port ${port}`);
    expect(install.command).toContain("--server");
    expect(install.command).toContain("https://chat.example.com");
    expect(install.command).toContain("ocp_pair.secret");
    expect(install.command).toContain("install/connector/0.23.0");
  });

  it("does not install over a running connector whose pairing it cannot read", async () => {
    // A server's own connector can keep its configuration somewhere else.
    const server = track(
      machine({
        version: "0.23.0",
        connectorId: null,
        linked: false,
        linkPort: null,
        service: true,
      }),
    );

    await expect(server.machineLinks.link(request)).rejects.toThrow(
      "laptop already runs a Host Connector that keeps its pairing in another place. It keeps working over SSH.",
    );
    expect(server.kinds()).toEqual(["probe"]);
  });

  it("installs over a program that was never paired", async () => {
    const laptop = track(
      machine({ version: "0.23.0", connectorId: null, linked: false, linkPort: null }),
    );

    await expect(laptop.machineLinks.link(request)).resolves.toEqual({
      installed: true,
    });
    expect(laptop.kinds()).toEqual(["probe", "install"]);
  });

  it("tries another port when the machine refuses the forward", async () => {
    const laptop = track(machine());
    laptop.state.installFailures.push({
      code: 255,
      stderr: "Error: remote port forwarding failed for listen port 23456",
    });

    await expect(laptop.machineLinks.link(request)).resolves.toEqual({
      installed: true,
    });

    expect(laptop.kinds()).toEqual(["probe", "install", "install"]);
    for (const install of laptop.commands.slice(1)) {
      const forward = install.args[install.args.indexOf("-R") + 1]!;
      expect(install.command).toContain(`--link-port ${forward.split(":")[1]}`);
    }
  });

  it("gives up after three refused ports and says why without the pairing code", async () => {
    const laptop = track(machine());
    const refused = {
      code: 255,
      stderr: "Error: remote port forwarding failed for listen port 23456",
    };
    laptop.state.installFailures.push(refused, refused, refused, refused);

    const failure = await laptop.machineLinks
      .link(request)
      .catch((error: Error) => error.message);

    expect(laptop.kinds()).toEqual(["probe", "install", "install", "install"]);
    expect(failure).toContain("remote port forwarding failed");
    expect(failure).not.toContain("ocp_pair.secret");
  });

  it("does not retry a failure of the installer itself", async () => {
    const laptop = track(machine());
    laptop.state.installFailures.push({
      code: 1,
      stderr: "Log in to the macOS desktop and retry as that user without sudo.",
    });

    await expect(laptop.machineLinks.link(request)).rejects.toThrow(
      "Log in to the macOS desktop and retry as that user without sudo.",
    );
    expect(laptop.kinds()).toEqual(["probe", "install"]);
  });

  it("says so when the machine cannot be reached or runs Windows", async () => {
    const away = track(machine());
    away.state.unreachable = { code: 255, stderr: "" };
    await expect(away.machineLinks.link(request)).rejects.toThrow(
      "Could not reach laptop over SSH.",
    );

    const windows = track(machine());
    windows.state.unreachable = {
      code: 1,
      stderr: "'sh' is not recognized as an internal or external command",
    };
    await expect(windows.machineLinks.link(request)).rejects.toThrow(
      "laptop runs Windows",
    );
  });

  it("refuses an alias that could be read as an ssh option", async () => {
    const laptop = track(machine());

    await expect(
      laptop.machineLinks.link({ ...request, sshAlias: "-oProxyCommand=x" }),
    ).rejects.toThrow("Invalid SSH host alias.");
    expect(laptop.commands).toEqual([]);
  });
});

describe("keeping a machine's link open", () => {
  it("reports connecting, then up once the link has outlived a refused forward", async () => {
    const laptop = track(machine({ ...linked }));

    laptop.machineLinks.set(["laptop"]);
    expect(laptop.events).toEqual([
      { sshAlias: "laptop", state: "connecting", error: null },
    ]);

    const link = await laptop.link(0);
    expect(link.args).toEqual(sshLinkArgs("laptop", 23_456, "chat.example.com", 443));
    // Still connecting until the settle time has passed.
    expect(laptop.states()).toEqual(["connecting"]);

    await laptop.settle(0);
    await until(() =>
      expect(laptop.events.at(-1)).toEqual({
        sshAlias: "laptop",
        state: "up",
        error: null,
      }),
    );
    // The port the connector already listens through is kept.
    expect(laptop.kinds()).toEqual(["probe"]);
  });

  it("never reports up for a link that ends before it settles", async () => {
    const laptop = track(machine({ ...linked }));
    laptop.machineLinks.set(["laptop"]);

    (await laptop.link(0)).exit("Connection closed by remote host");

    await until(() => expect(laptop.states()).toEqual(["connecting", "down"]));
    expect(laptop.events[1]!.error).toBe("Connection closed by remote host");
  });

  it("reconnects after the connection drops, keeping the same port", async () => {
    const laptop = track(machine({ ...linked }));
    laptop.machineLinks.set(["laptop"]);
    await laptop.settle(0);
    await until(() => expect(laptop.states()).toEqual(["connecting", "up"]));

    (await laptop.link(0)).exit(
      "Timeout, server laptop not responding.\nConnection to laptop closed.",
    );
    await until(() => expect(laptop.states().at(-1)).toBe("down"));
    expect(laptop.events.at(-1)!.error).toBe(
      "Timeout, server laptop not responding.\nConnection to laptop closed.",
    );

    // The first wait is a second at most.
    const wait = await laptop.wait(1);
    expect(wait.ms).toBeGreaterThanOrEqual(500);
    expect(wait.ms).toBeLessThanOrEqual(1_000);
    wait.finish();

    const second = await laptop.link(1);
    expect(second.remotePort).toBe(23_456);
    expect(laptop.states()).toEqual(["connecting", "up", "down", "connecting"]);
    expect(laptop.kinds()).toEqual(["probe", "probe"]);
  });

  it("says the connection closed when ssh ends without a word", async () => {
    const laptop = track(machine({ ...linked }));
    laptop.machineLinks.set(["laptop"]);
    await laptop.settle(0);
    await until(() => expect(laptop.states().at(-1)).toBe("up"));

    (await laptop.link(0)).exit();

    await until(() =>
      expect(laptop.events.at(-1)).toEqual({
        sshAlias: "laptop",
        state: "down",
        error: "The SSH connection to laptop closed.",
      }),
    );
  });

  it("gives the connector a port when it has none", async () => {
    const laptop = track(machine({ ...linked, linkPort: null }));
    laptop.machineLinks.set(["laptop"]);

    const link = await laptop.link(0);

    expect(laptop.kinds()).toEqual(["probe", "port"]);
    expect(laptop.state.installed!.linkPort).toBe(link.remotePort);
    expect(link.remotePort).toBeGreaterThanOrEqual(20_000);
  });

  it("moves to a new port at once when the old one is refused", async () => {
    const laptop = track(machine({ ...linked }));
    laptop.machineLinks.set(["laptop"]);

    (await laptop.link(0)).exit(
      "Warning: remote port forwarding failed for listen port 23456",
    );

    // No wait: the port is usually held by a link that dropped without closing.
    const retry = await laptop.wait(1);
    expect(retry.ms).toBe(0);
    // Nor an outage to show: the link is a moment from being back.
    expect(laptop.states()).not.toContain("down");
    retry.finish();

    const second = await laptop.link(1);
    expect(laptop.kinds()).toEqual(["probe", "probe", "port"]);
    expect(laptop.commands[2]!.command).toContain(
      `link-port --port ${second.remotePort}`,
    );
    // The connector on the machine learns the port before the link uses it.
    expect(laptop.state.installed!.linkPort).toBe(second.remotePort);
  });

  it("stops hurrying and explains when every port is refused", async () => {
    const laptop = track(machine({ ...linked }));
    laptop.machineLinks.set(["laptop"]);
    (await laptop.link(0)).exit(
      "Warning: remote port forwarding failed for listen port 23456",
    );
    (await laptop.wait(1)).finish();

    (await laptop.link(1)).exit(
      "Warning: remote port forwarding failed for listen port 30000",
    );

    await until(() =>
      expect(laptop.events.at(-1)).toEqual({
        sshAlias: "laptop",
        state: "down",
        error:
          "laptop refused to forward a port over SSH. Its SSH server may have port forwarding turned off.",
      }),
    );
    // waits: settle, the immediate retry, settle, then a real wait.
    expect((await laptop.wait(3)).ms).toBeGreaterThan(0);
  });

  it("brings an older connector up to this version before linking", async () => {
    const laptop = track(machine({ ...linked, version: "0.22.4" }));
    laptop.machineLinks.set(["laptop"]);

    await laptop.link(0);

    expect(laptop.kinds()).toEqual(["probe", "upgrade", "probe"]);
    const upgrade = laptop.commands[1]!;
    expect(upgrade.command).toContain("install/connector/0.23.0");
    expect(upgrade.command).toContain("sh -s -- --upgrade");
    expect(upgrade.command).not.toContain("--pair-code");
    expect(laptop.state.installed!.version).toBe("0.23.0");
  });

  it("never downgrades a connector that is newer than this one", async () => {
    const laptop = track(machine({ ...linked, version: "0.24.0" }));
    laptop.machineLinks.set(["laptop"]);

    await laptop.link(0);

    expect(laptop.kinds()).toEqual(["probe"]);
    expect(laptop.state.installed!.version).toBe("0.24.0");
  });

  it("links an older connector anyway when its upgrade fails", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    const laptop = track(machine({ ...linked, version: "0.22.4" }));
    laptop.state.upgradeFailure = { code: 1, stderr: "curl: (22) 404" };
    laptop.machineLinks.set(["laptop"]);

    await laptop.link(0);
    await laptop.settle(0);

    await until(() => expect(laptop.states()).toEqual(["connecting", "up"]));
    expect(laptop.kinds()).toEqual(["probe", "upgrade"]);
    expect(log).toHaveBeenCalledWith(expect.stringContaining("curl: (22) 404"));
  });

  it("reports a machine whose connector is gone instead of linking nothing", async () => {
    const laptop = track(machine());
    laptop.machineLinks.set(["laptop"]);

    await until(() =>
      expect(laptop.events.at(-1)).toEqual({
        sshAlias: "laptop",
        state: "down",
        error:
          "The Host Connector on laptop is no longer set up. Remove the machine and add it again.",
      }),
    );
    expect(laptop.links).toEqual([]);
  });

  it("does not link through a connector that was paired by hand", async () => {
    const laptop = track(machine({ ...linked, linked: false, linkPort: null }));
    laptop.machineLinks.set(["laptop"]);

    await until(() => expect(laptop.states().at(-1)).toBe("down"));
    expect(laptop.links).toEqual([]);
    expect(laptop.kinds()).toEqual(["probe"]);
  });

  it("waits longer between attempts, but never more than thirty seconds", async () => {
    const laptop = track(machine({ ...linked }));
    laptop.state.unreachable = { code: 255, stderr: "" };
    laptop.machineLinks.set(["laptop"]);

    const waits: number[] = [];
    for (let index = 0; index < 12; index += 1) {
      const wait = await laptop.wait(index);
      waits.push(wait.ms);
      wait.finish();
    }

    expect(laptop.events[1]).toEqual({
      sshAlias: "laptop",
      state: "down",
      error: "Could not reach laptop over SSH.",
    });
    expect(waits[0]).toBeLessThanOrEqual(1_000);
    expect(waits[1]).toBeGreaterThanOrEqual(1_000);
    expect(waits[3]).toBeGreaterThanOrEqual(4_000);
    for (const wait of waits) expect(wait).toBeLessThanOrEqual(30_000);
    // Once at the cap, every wait is at least half of it.
    for (const wait of waits.slice(6)) expect(wait).toBeGreaterThanOrEqual(15_000);
    expect(laptop.links).toEqual([]);
  });

  it("starts from short waits again after a link has been up", async () => {
    const laptop = track(machine({ ...linked }));
    laptop.state.unreachable = { code: 255, stderr: "" };
    laptop.machineLinks.set(["laptop"]);
    for (let index = 0; index < 5; index += 1) (await laptop.wait(index)).finish();

    // The fifth wait has just ended; the attempt after it gets through.
    laptop.state.unreachable = null;
    const link = await laptop.link(0);
    await laptop.settle(5);
    await until(() => expect(laptop.states().at(-1)).toBe("up"));

    link.exit();
    expect((await laptop.wait(6)).ms).toBeLessThanOrEqual(1_000);
  });

  it("tries again now, and repeats the state, when the server asks again", async () => {
    const laptop = track(machine({ ...linked }));
    laptop.state.unreachable = { code: 255, stderr: "" };
    laptop.machineLinks.set(["laptop"]);
    const wait = await laptop.wait(0);
    expect(wait.signal.aborted).toBe(false);
    laptop.state.unreachable = null;
    const before = laptop.events.length;

    // A server that reconnected has forgotten what it was told.
    laptop.machineLinks.set(["laptop"]);

    expect(laptop.events[before]).toEqual({
      sshAlias: "laptop",
      state: "down",
      error: "Could not reach laptop over SSH.",
    });
    expect(wait.signal.aborted).toBe(true);
    await laptop.link(0);
    expect(laptop.links).toHaveLength(1);
  });

  it("closes the links of machines that are no longer listed", async () => {
    const laptop = track(machine({ ...linked }));
    laptop.machineLinks.set(["laptop", "desk"]);
    await until(() => expect(laptop.links).toHaveLength(2));
    const [first, second] = laptop.links;
    const desk = [first!, second!].find((link) => link.args.at(-1) === "desk")!;
    const kept = [first!, second!].find((link) => link.args.at(-1) === "laptop")!;
    const before = laptop.events.length;

    laptop.machineLinks.set(["laptop"]);

    expect(desk.signals).toEqual(["SIGTERM"]);
    expect(kept.signals).toEqual([]);
    // Nothing more is said about the machine that left.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(
      laptop.events.slice(before).filter((event) => event.sshAlias === "desk"),
    ).toEqual([]);
    expect(laptop.links).toHaveLength(2);
  });

  it("closes a machine's link before installing on it again", async () => {
    const laptop = track(machine({ ...linked }));
    laptop.machineLinks.set(["laptop"]);
    const link = await laptop.link(0);

    await expect(
      laptop.machineLinks.link({
        type: "link_machine",
        sshAlias: "laptop",
        pairCode: "ocp_pair.secret",
        name: "laptop",
      }),
    ).resolves.toEqual({ existing: { connectorId: "connector-laptop" } });

    expect(link.signals).toEqual(["SIGTERM"]);
  });
});

describe("removing a machine", () => {
  it("closes the link and removes the machine's connector", async () => {
    const laptop = track(machine({ ...linked }));
    laptop.machineLinks.set(["laptop"]);
    const link = await laptop.link(0);

    await laptop.machineLinks.unlink("laptop", true);

    expect(link.signals).toEqual(["SIGTERM"]);
    expect(laptop.kinds()).toEqual(["probe", "uninstall"]);
    expect(laptop.commands[1]!.command).toContain("overtchat-connector\" uninstall");
    expect(laptop.state.installed).toBeNull();
    // Nothing reconnects afterwards.
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(laptop.links).toHaveLength(1);
  });

  it("only closes the link when the connector is to stay", async () => {
    const laptop = track(machine({ ...linked }));
    laptop.machineLinks.set(["laptop"]);
    const link = await laptop.link(0);

    await laptop.machineLinks.unlink("laptop", false);

    expect(link.signals).toEqual(["SIGTERM"]);
    expect(laptop.kinds()).toEqual(["probe"]);
    expect(laptop.state.installed).not.toBeNull();
  });

  it("reports a machine it could not reach to remove the connector", async () => {
    const laptop = track(machine({ ...linked }));
    laptop.state.uninstallFailure = { code: 255, stderr: "" };

    await expect(laptop.machineLinks.unlink("laptop", true)).rejects.toThrow(
      "Could not reach laptop over SSH.",
    );
    laptop.state.uninstallFailure = { code: 1, stderr: "Permission denied" };
    await expect(laptop.machineLinks.unlink("laptop", true)).rejects.toThrow(
      "The Host Connector removal on laptop failed:\nPermission denied",
    );
  });
});

describe("shutting down", () => {
  it("closes every link and starts none afterwards", async () => {
    const laptop = machine({ ...linked });
    laptop.machineLinks.set(["laptop", "desk"]);
    await until(() => expect(laptop.links).toHaveLength(2));
    const before = laptop.events.length;

    await laptop.machineLinks.stop();

    expect(laptop.links.map((link) => link.signals)).toEqual([["SIGTERM"], ["SIGTERM"]]);
    laptop.machineLinks.set(["laptop"]);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(laptop.links).toHaveLength(2);
    expect(laptop.events).toHaveLength(before);
  });

  it("ends a wait between attempts instead of sitting it out", async () => {
    const laptop = machine({ ...linked });
    laptop.state.unreachable = { code: 255, stderr: "" };
    laptop.machineLinks.set(["laptop"]);
    const wait = await laptop.wait(0);

    await laptop.machineLinks.stop();

    expect(wait.signal.aborted).toBe(true);
    expect(laptop.kinds()).toEqual(["probe"]);
  });
});
