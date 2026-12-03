import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  HostConnectorRequestError,
  MACHINE_UNSUPPORTED,
} from "@overtchat/agent-bridge";
import { HostConnectorInstalls } from "./installs";

const machine = { connectorId: "server", sshAlias: "laptop" };

function deferred() {
  let resolve!: () => void;
  let reject!: (cause: unknown) => void;
  const promise = new Promise<void>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}

describe("Host Connector installs over SSH", () => {
  it("shows an install while it runs, only to the administrator who started it", async () => {
    const installs = new HostConnectorInstalls();
    const install = deferred();

    installs.track("alice", machine, install.promise);

    expect(installs.list("alice")).toEqual([
      { ...machine, status: "running", error: null },
    ]);
    expect(installs.list("bob")).toEqual([]);
    install.resolve();
    await install.promise;
    // The connector it installed is what shows from here on.
    expect(installs.list("alice")).toEqual([]);
  });

  it("keeps a failure to read, then lets it go", async () => {
    let now = 1_000;
    const installs = new HostConnectorInstalls(() => now);
    const install = deferred();
    installs.track("alice", machine, install.promise);

    install.reject(new Error("Could not reach laptop over SSH."));
    await install.promise.catch(() => {});

    expect(installs.list("alice")).toEqual([
      { ...machine, status: "failed", error: "Could not reach laptop over SSH." },
    ]);
    now += 16 * 60_000;
    expect(installs.list("alice")).toEqual([]);
  });

  it("marks a machine that cannot have a connector, so no command is offered", async () => {
    const installs = new HostConnectorInstalls();
    const install = deferred();
    installs.track("alice", machine, install.promise);

    install.reject(
      new HostConnectorRequestError("laptop runs Windows.", MACHINE_UNSUPPORTED),
    );
    await install.promise.catch(() => {});

    expect(installs.list("alice")).toEqual([
      {
        ...machine,
        status: "failed",
        error: "laptop runs Windows.",
        unsupported: true,
      },
    ]);
  });

  it("says for a while which connector the machine ended up on", async () => {
    let now = 1_000;
    const installs = new HostConnectorInstalls(() => now);
    installs.track("alice", machine, Promise.resolve("laptop-connector"));
    await Promise.resolve();

    expect(installs.list("alice")).toEqual([
      {
        ...machine,
        status: "installed",
        error: null,
        machineConnectorId: "laptop-connector",
      },
    ]);
    now += 2 * 60_000 + 1;
    expect(installs.list("alice")).toEqual([]);
  });

  it("counts a machine as installed once its connector has paired", async () => {
    const installs = new HostConnectorInstalls(() => 1_000);
    const install = deferred();
    installs.track("alice", machine, install.promise);

    installs.settle("alice", machine, "laptop-connector");

    const installed = {
      ...machine,
      status: "installed",
      error: null,
      machineConnectorId: "laptop-connector",
    };
    expect(installs.list("alice")).toEqual([installed]);
    // The request that started it was lost when its connector reconnected.
    install.reject(new Error("reconnected before the request completed"));
    await install.promise.catch(() => {});
    expect(installs.list("alice")).toEqual([installed]);
  });

  it("settles nothing for a machine no install was started for", () => {
    const installs = new HostConnectorInstalls();

    installs.settle("alice", machine, "laptop-connector");

    expect(installs.list("alice")).toEqual([]);
  });

  it("follows the newest install for a machine", async () => {
    const installs = new HostConnectorInstalls();
    const first = deferred();
    const second = deferred();
    installs.track("alice", machine, first.promise);
    installs.track("alice", machine, second.promise);

    first.reject(new Error("The first one failed."));
    await first.promise.catch(() => {});

    expect(installs.list("alice")).toEqual([
      { ...machine, status: "running", error: null },
    ]);
  });
});
