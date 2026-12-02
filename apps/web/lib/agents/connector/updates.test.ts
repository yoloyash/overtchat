import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import type { ConnectorUpdateResult } from "@overtchat/agent-bridge";

import { HostConnectorUpdates } from "./updates";

function deferred() {
  let resolve!: (result: ConnectorUpdateResult) => void;
  let reject!: (cause: Error) => void;
  const promise = new Promise<ConnectorUpdateResult>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("HostConnectorUpdates", () => {
  it("keeps an update running while the connector restarts, until its version settles it", async () => {
    const updates = new HostConnectorUpdates();
    const request = deferred();
    updates.start("laptop", request.promise);

    expect(updates.get("laptop")).toEqual({ status: "running", error: null });

    // The connector goes away mid-request when the upgrade restarts it.
    request.reject(new Error("The OvertChat Host Connector disconnected."));
    await Promise.resolve();
    expect(updates.get("laptop")).toEqual({ status: "running", error: null });

    updates.finish("laptop");
    expect(updates.get("laptop")).toBeNull();
  });

  it("reports the connector's reason when the upgrade fails", async () => {
    const updates = new HostConnectorUpdates();
    const request = deferred();
    updates.start("laptop", request.promise);

    request.resolve({ status: "failed", error: "The download failed." });
    await Promise.resolve();

    expect(updates.get("laptop")).toEqual({
      status: "failed",
      error: "The download failed.",
    });
  });

  it("forgets an update the connector did not need", async () => {
    const updates = new HostConnectorUpdates();
    updates.start("laptop", Promise.resolve({ status: "current" }));
    await Promise.resolve();

    expect(updates.get("laptop")).toBeNull();
  });

  it("ignores the answer to an update that a later one replaced", async () => {
    const updates = new HostConnectorUpdates();
    const first = deferred();
    updates.start("laptop", first.promise);
    updates.start("laptop", new Promise(() => {}));

    first.resolve({ status: "failed", error: "Old failure." });
    await Promise.resolve();

    expect(updates.get("laptop")).toEqual({ status: "running", error: null });
  });

  it("fails an update that never shows the new version, then lets the failure go", () => {
    let now = 0;
    const updates = new HostConnectorUpdates(() => now);
    updates.start("laptop", new Promise(() => {}));

    now = 10 * 60_000;
    expect(updates.get("laptop")).toMatchObject({ status: "running" });
    now += 1;
    expect(updates.get("laptop")).toEqual({
      status: "failed",
      error: expect.stringContaining("did not finish"),
    });
    now = 25 * 60_000 + 1;
    expect(updates.get("laptop")).toBeNull();
  });
});
