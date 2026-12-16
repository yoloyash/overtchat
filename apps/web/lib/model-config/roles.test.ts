import { describe, expect, it } from "vitest";
import {
  MODEL_ROLES,
  ModelRoleSchema,
  TASK_ROLES,
  isModelRole,
  isTaskRole,
  modelRole,
  modelRoleDefinition,
} from "./roles";

describe("model roles", () => {
  it("keeps the ids that are persisted in the database", () => {
    // A stored assignment carries a role id, so renaming one silently orphans
    // a row. This asserts the wire values rather than the code's opinion.
    expect(MODEL_ROLES.map((role) => role.id)).toEqual(["title"]);
    expect(TASK_ROLES.map((role) => role.id)).toEqual(["title"]);
  });

  it("treats every role as a task role", () => {
    for (const role of MODEL_ROLES) {
      expect(isTaskRole(role.id)).toBe(role.kind === "task");
    }
  });

  it("treats an unknown role as nothing rather than failing", () => {
    // Tier roles from a build that still had them are skipped, not thrown.
    expect(modelRoleDefinition("tier_quantum")).toBeUndefined();
    expect(isModelRole("tier_deep")).toBe(false);
    expect(isTaskRole("tier_deep")).toBe(false);
    expect(ModelRoleSchema.safeParse("tier_deep").success).toBe(false);
  });

  it("returns a definition for a role the code names", () => {
    expect(modelRole("title")).toEqual({
      id: "title",
      kind: "task",
    });
  });
});
