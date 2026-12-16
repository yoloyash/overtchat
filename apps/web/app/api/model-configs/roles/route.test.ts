import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  roleAssignmentIds: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@/lib/auth/server", () => ({
  auth: { api: { getSession: mocks.getSession } },
}));
vi.mock("@/lib/db/modelRoleAssignments", () => ({
  roleAssignmentIds: mocks.roleAssignmentIds,
}));

import { GET } from "./route";

function request(): Request {
  return new Request("http://server.test/api/model-configs/roles");
}

describe("role assignments", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.getSession.mockResolvedValue({ user: { id: "admin", role: "admin" } });
    mocks.roleAssignmentIds.mockReturnValue({
      title: "cheap-model",
    });
  });

  it("lists every role, with null for one nobody assigned", async () => {
    const response = await GET(request());

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      roles: [
        { role: "title", kind: "task", modelConfigId: "cheap-model" },
      ],
    });
  });

  it("requires a session and an administrator", async () => {
    mocks.getSession.mockResolvedValue(null);
    expect((await GET(request())).status).toBe(401);

    mocks.getSession.mockResolvedValue({ user: { id: "member", role: "user" } });
    expect((await GET(request())).status).toBe(403);
  });
});
