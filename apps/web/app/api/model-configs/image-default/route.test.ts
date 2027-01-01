import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  setDefaultImageModelConfig: vi.fn(),
  toAdminModelConfig: vi.fn((row) => row),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/db/modelConfigs", () => ({
  setDefaultImageModelConfig: mocks.setDefaultImageModelConfig,
  toAdminModelConfig: mocks.toAdminModelConfig,
}));

import { PUT } from "./route";

function request(modelConfigId: unknown = "image-model"): Request {
  return new Request("http://server.test/api/model-configs/image-default", {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ modelConfigId }),
  });
}

describe("default image model selection", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getSession.mockResolvedValue({
      user: { id: "admin", role: "admin" },
    });
    mocks.setDefaultImageModelConfig.mockReturnValue({
      status: "updated",
      modelConfig: { id: "image-model", imageDefault: true },
    });
  });

  it("lets an administrator choose the default image model", async () => {
    const response = await PUT(request());

    expect(response.status).toBe(200);
    expect(mocks.setDefaultImageModelConfig).toHaveBeenCalledWith("image-model");
    await expect(response.json()).resolves.toMatchObject({
      imageDefault: { id: "image-model", imageDefault: true },
    });
  });

  it("refuses everyone but administrators", async () => {
    mocks.getSession.mockResolvedValue({ user: { id: "user", role: "user" } });
    expect((await PUT(request())).status).toBe(403);
    mocks.getSession.mockResolvedValue(null);
    expect((await PUT(request())).status).toBe(401);
    expect(mocks.setDefaultImageModelConfig).not.toHaveBeenCalled();
  });

  it("rejects a model that is missing, not an image model, or switched off", async () => {
    mocks.setDefaultImageModelConfig.mockReturnValue({ status: "not_found" });
    expect((await PUT(request())).status).toBe(404);
    mocks.setDefaultImageModelConfig.mockReturnValue({ status: "disabled" });
    expect((await PUT(request())).status).toBe(400);
    expect((await PUT(request(null))).status).toBe(400);
  });
});
