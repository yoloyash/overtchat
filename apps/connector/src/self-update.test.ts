import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  canSelfUpdate,
  runSelfUpdate,
  selfUpdateCommand,
  untilStopping,
} from "./self-update.js";

const home = path.resolve("/home/test");
const installed = path.join(
  home,
  ".local",
  "lib",
  "overtchat",
  "connector",
  "0.23.0.abc123",
  "overtchat-connector.mjs",
);
const launcher = {
  OVERTCHAT_CONNECTOR_LAUNCHER: path.join(home, ".local", "bin", "overtchat-connector"),
};

describe("whether a connector can replace itself", () => {
  it("can when the release installer put it there on Linux or macOS", () => {
    expect(canSelfUpdate(launcher, "linux", installed, home)).toBe(true);
    expect(canSelfUpdate(launcher, "darwin", installed, home)).toBe(true);
  });

  it("cannot on Windows, where the installer does not upgrade in place", () => {
    expect(canSelfUpdate(launcher, "win32", installed, home)).toBe(false);
  });

  it("cannot when it was not started by the installed launcher", () => {
    expect(canSelfUpdate({}, "linux", installed, home)).toBe(false);
    expect(
      canSelfUpdate({ OVERTCHAT_CONNECTOR_LAUNCHER: "" }, "linux", installed, home),
    ).toBe(false);
  });

  it("cannot when it runs from somewhere else, even with the launcher variable set", () => {
    // An agent started by an installed connector inherits the variable and
    // may itself start a connector from a source checkout.
    for (const entry of [
      path.join(home, "dev", "overtchat", "apps", "connector", "src", "cli.ts"),
      // A sibling whose name only starts the same way.
      path.join(home, ".local", "lib", "overtchat", "connector-old", "cli.mjs"),
      path.join(home, ".local", "lib", "overtchat", "connector"),
      undefined,
    ]) {
      expect(canSelfUpdate(launcher, "linux", entry, home)).toBe(false);
    }
  });

  it("looks through a relative path to where the program really is", () => {
    const roundabout = path.join(
      home,
      ".local",
      "lib",
      "overtchat",
      "connector",
      "..",
      "..",
      "elsewhere",
      "cli.mjs",
    );
    expect(canSelfUpdate(launcher, "linux", roundabout, home)).toBe(false);
  });
});

describe("the upgrade a connector runs on its own machine", () => {
  it("downloads the installer for the wanted release whole, then upgrades", () => {
    expect(selfUpdateCommand("0.24.0", {})).toBe(
      "installer=$(curl --proto '=https' --tlsv1.2 -fsSL 'https://overtchat.com/install/connector/0.24.0')" +
        ` && printf '%s\\n' "$installer" | sh -s -- --upgrade`,
    );
  });

  it("refuses a version that is not a release", () => {
    expect(() => selfUpdateCommand("0.24.0; rm -rf ~", {})).toThrow(
      "Invalid Host Connector version.",
    );
    expect(() => selfUpdateCommand("latest", {})).toThrow(
      "Invalid Host Connector version.",
    );
  });

  it("runs an installer already on the machine when one is named", () => {
    expect(
      selfUpdateCommand("0.24.0", {
        OVERTCHAT_CONNECTOR_INSTALLER_FILE: "/tmp/it's here/install-connector.sh",
        OVERTCHAT_CONNECTOR_RELEASE_DIRECTORY: "/tmp/release",
      }),
    ).toBe("sh '/tmp/it'\\''s here/install-connector.sh' --upgrade");
  });
});

describe("updating a connector", () => {
  it("does nothing when the connector is already on that version or a later one", async () => {
    // With no launcher in the environment, anything else would be a failure.
    await expect(runSelfUpdate("0.23.0", "0.23.0", {})).resolves.toEqual({
      status: "current",
    });
    await expect(runSelfUpdate("0.22.0", "0.23.0", {})).resolves.toEqual({
      status: "current",
    });
    await expect(runSelfUpdate("0.23.0", "dev", {})).resolves.toEqual({
      status: "current",
    });
  });

  it("says so when this connector cannot update itself", async () => {
    await expect(runSelfUpdate("0.24.0", "0.23.0", {})).resolves.toEqual({
      status: "failed",
      error: "This Host Connector cannot update itself.",
    });
  });
});

describe("waiting for an upgrade that stops the connector", () => {
  it("passes on what the upgrade says when it ends first", async () => {
    const stopping = new AbortController();
    await expect(untilStopping(Promise.resolve(3), stopping.signal)).resolves.toBe(3);
    await expect(
      untilStopping(Promise.reject(new Error("no")), stopping.signal),
    ).rejects.toThrow("no");
    // Without a signal there is nothing else to wait for.
    await expect(untilStopping(Promise.resolve(4))).resolves.toBe(4);
  });

  it("stops waiting the moment the connector begins to stop", async () => {
    const stopping = new AbortController();
    const waiting = untilStopping(new Promise<number>(() => {}), stopping.signal);
    stopping.abort();
    await expect(waiting).rejects.toThrow(
      "The Host Connector is restarting for its update.",
    );
  });

  it("does not start waiting once the connector is stopping", async () => {
    const stopping = new AbortController();
    stopping.abort();
    await expect(
      untilStopping(new Promise<number>(() => {}), stopping.signal),
    ).rejects.toThrow("The Host Connector is restarting for its update.");
  });
});
