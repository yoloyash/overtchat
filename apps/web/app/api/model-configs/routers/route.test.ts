import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  createModelRouter: vi.fn(),
  updateModelRouter: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/db/modelConfigs", () => ({
  toAdminModelConfig: (row: unknown) => row,
}));
vi.mock("@/lib/db/modelRouters", () => ({
  createModelRouter: mocks.createModelRouter,
  updateModelRouter: mocks.updateModelRouter,
}));

import { POST } from "./route";
import { PUT } from "./[id]/route";

const input = {
  label: "Auto",
  enabled: true,
  router: {
    patterns: [{ pattern: "^/code\\b", modelConfigId: "coder" }],
    conditions: [{ condition: "needs care", modelConfigId: "thinker" }],
    defaultModelConfigId: "default",
    scoring: { modelConfigId: "scorer", threshold: 0.7 },
  },
};

function request(method: "POST" | "PUT", body: unknown): Request {
  return new Request("http://server.test/api/model-configs/routers", {
    method,
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
}

const create = (body: unknown) => POST(request("POST", body));
const update = (body: unknown, id = "router") =>
  PUT(request("PUT", body), { params: Promise.resolve({ id }) });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getSession.mockResolvedValue({ user: { id: "admin", role: "admin" } });
  mocks.createModelRouter.mockImplementation((value) => ({
    status: "saved",
    modelConfig: { id: "router", ...value },
  }));
  mocks.updateModelRouter.mockImplementation((id, value) => ({
    status: "saved",
    modelConfig: { id, ...value },
  }));
});

describe.each([
  ["creating", create, mocks.createModelRouter],
  ["updating", update, mocks.updateModelRouter],
] as const)("%s a router", (_name, send, save) => {
  it("is for administrators", async () => {
    mocks.getSession.mockResolvedValue(null);
    expect((await send(input)).status).toBe(401);
    mocks.getSession.mockResolvedValue({ user: { id: "user", role: "user" } });
    expect((await send(input)).status).toBe(403);
    expect(save).not.toHaveBeenCalled();
  });

  it.each([
    ["a body that is not JSON", "{", "Invalid input"],
    ["no name", { ...input, label: "" }, "Display name is required"],
    [
      "a broken pattern",
      {
        ...input,
        router: {
          ...input.router,
          patterns: [{ pattern: "(", modelConfigId: "coder" }],
        },
      },
      "Invalid pattern",
    ],
    [
      "conditions without a scoring model",
      { ...input, router: { ...input.router, scoring: null } },
      "Conditions need a scoring model",
    ],
  ])("rejects %s before saving", async (_case, body, error) => {
    const response = await send(body);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: expect.stringContaining(error),
    });
    expect(save).not.toHaveBeenCalled();
  });

  it("reports a model the router cannot use", async () => {
    save.mockReturnValue({
      status: "invalid",
      error: "A router cannot use another router",
    });

    const response = await send(input);

    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
      error: "A router cannot use another router",
    });
  });
});

it("creates a router and returns it as the settings list shows it", async () => {
  const response = await create(input);

  expect(response.status).toBe(201);
  expect(mocks.createModelRouter).toHaveBeenCalledWith(input);
  await expect(response.json()).resolves.toEqual({
    modelConfig: { id: "router", ...input },
  });
});

it("updates the router named in the path", async () => {
  const response = await update({ ...input, enabled: false }, "router-2");

  expect(response.status).toBe(200);
  expect(mocks.updateModelRouter).toHaveBeenCalledWith("router-2", {
    ...input,
    enabled: false,
  });
  await expect(response.json()).resolves.toMatchObject({
    modelConfig: { id: "router-2", enabled: false },
  });
});

it("does not update a model that is not a router", async () => {
  mocks.updateModelRouter.mockReturnValue({ status: "not_found" });
  expect((await update(input, "chat-model")).status).toBe(404);
});
