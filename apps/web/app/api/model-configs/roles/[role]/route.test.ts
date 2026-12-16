import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  setRoleModelConfig: vi.fn(),
  toAdminModelConfig: vi.fn((row) => row),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/db/modelConfigs", () => ({
  toAdminModelConfig: mocks.toAdminModelConfig,
}));
vi.mock("@/lib/db/modelRoleAssignments", () => ({
  setRoleModelConfig: mocks.setRoleModelConfig,
}));
vi.mock("@/lib/model-config/legacy-clients", () => ({
  adminModelConfigForClient: (_req: Request, model: unknown) => model,
}));

import { PUT } from "./route";

function request(body: unknown, role = "title"): Request {
  return new Request(`http://server.test/api/model-configs/roles/${role}`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
}

function params(role: string) {
  return { params: Promise.resolve({ role }) };
}

describe("role assignment updates", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "admin", role: "admin" } });
    mocks.setRoleModelConfig.mockReturnValue({
      status: "updated",
      modelConfig: { id: "deep-model", label: "Deep", modelType: "chat" },
    });
  });

  it("assigns a role and returns the model it now points at", async () => {
    const response = await PUT(
      request({ modelConfigId: "deep-model" }),
      params("title"),
    );

    expect(response.status).toBe(200);
    expect(mocks.setRoleModelConfig).toHaveBeenCalledWith(
      "title",
      "deep-model",
    );
    await expect(response.json()).resolves.toEqual({
      role: "title",
      modelConfig: { id: "deep-model", label: "Deep", modelType: "chat" },
    });
  });

  it("clears a role with a null id", async () => {
    mocks.setRoleModelConfig.mockReturnValue({
      status: "updated",
      modelConfig: null,
    });

    const response = await PUT(
      request({ modelConfigId: null }),
      params("title"),
    );

    expect(response.status).toBe(200);
    expect(mocks.setRoleModelConfig).toHaveBeenCalledWith(
      "title",
      null,
    );
    await expect(response.json()).resolves.toEqual({
      role: "title",
      modelConfig: null,
    });
  });

  it("rejects a role the registry does not contain", async () => {
    const response = await PUT(
      request({ modelConfigId: "deep-model" }, "tier_deep"),
      params("tier_deep"),
    );

    expect(response.status).toBe(404);
    expect(mocks.setRoleModelConfig).not.toHaveBeenCalled();
  });

  it("reports a missing model, a per-user model, and a malformed body", async () => {
    mocks.setRoleModelConfig.mockReturnValue({ status: "not_found" });
    expect(
      (await PUT(request({ modelConfigId: "gone" }), params("title")))
        .status,
    ).toBe(404);

    mocks.setRoleModelConfig.mockReturnValue({ status: "per_user" });
    expect(
      (await PUT(request({ modelConfigId: "mine" }), params("title")))
        .status,
    ).toBe(400);

    expect((await PUT(request({}), params("title"))).status).toBe(400);
  });

  it("requires an administrator", async () => {
    mocks.getSession.mockResolvedValue(null);
    expect(
      (await PUT(request({ modelConfigId: "deep-model" }), params("title")))
        .status,
    ).toBe(401);

    mocks.getSession.mockResolvedValue({ user: { id: "member", role: "user" } });
    expect(
      (await PUT(request({ modelConfigId: "deep-model" }), params("title")))
        .status,
    ).toBe(403);
    expect(mocks.setRoleModelConfig).not.toHaveBeenCalled();
  });
});
