import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({ startPi: vi.fn(), executeOnHost: vi.fn() }));
vi.mock("@overtchat/agent-runtime/pi/client", () => ({ startPi: mocks.startPi }));
vi.mock("@overtchat/agent-runtime/runtime/process", () => ({
  executeOnHost: mocks.executeOnHost,
}));

import { probePiTarget } from "./probe";

describe("Pi connection probe", () => {
  beforeEach(() => vi.clearAllMocks());

  it("lists models offline, with extensions, and stops the process", async () => {
    const model = { provider: "pi", id: "google/gemini", label: "Gemini" };
    const client = {
      getState: vi.fn().mockResolvedValue({}),
      getAvailableModels: vi.fn().mockResolvedValue([model]),
      stop: vi.fn().mockResolvedValue(undefined),
    };
    mocks.executeOnHost.mockResolvedValue({ stdout: "0.82.1\n", stderr: "" });
    mocks.startPi.mockReturnValue(client);

    const probe = await probePiTarget({ transport: "local" }, "pi");

    expect(probe).toMatchObject({ status: "ready", version: "0.82.1", models: [model] });
    expect(mocks.startPi).toHaveBeenCalledWith(expect.objectContaining({ transport: "local" }), {
      executable: "pi",
      noSession: true,
      extraArgs: ["--offline", "--no-skills", "--no-prompt-templates", "--no-context-files"],
    });
    expect(client.stop).toHaveBeenCalledOnce();
  });
});
