import { z } from "zod";

/**
 * The roles a model can be assigned to.
 *
 * A role is a named slot the server resolves to a model config through
 * `model_role_assignments`. It runs with no user to bill: a title is written
 * for the chat.
 *
 * Difficulty tiers are not roles. Each chat picks a model, or picks Auto and
 * lets the router resolve its tier from the user's routing settings.
 */
export const MODEL_ROLE_KINDS = ["task"] as const;
export type ModelRoleKind = (typeof MODEL_ROLE_KINDS)[number];

export const MODEL_ROLE_IDS = ["title"] as const;
export type ModelRoleId = (typeof MODEL_ROLE_IDS)[number];

export interface ModelRoleDefinition {
  id: ModelRoleId;
  kind: ModelRoleKind;
}

export const MODEL_ROLES: readonly ModelRoleDefinition[] = [
  { id: "title", kind: "task" },
];

/** Validates a role id from a request. Persisted values are checked separately. */
export const ModelRoleSchema = z.enum(MODEL_ROLE_IDS);

export function isModelRole(value: string): value is ModelRoleId {
  return (MODEL_ROLE_IDS as readonly string[]).includes(value);
}

/**
 * A stored role id is not trusted: a row can come from a build that knows a
 * role this one does not. Callers read definitions rather than switching on
 * raw strings, and anything else is skipped instead of thrown.
 */
export function modelRoleDefinition(
  id: string,
): ModelRoleDefinition | undefined {
  return MODEL_ROLES.find((role) => role.id === id);
}

/**
 * The definition of a role the code names directly. The id is typed, so a
 * missing entry is a programming error rather than bad input.
 */
export function modelRole(id: ModelRoleId): ModelRoleDefinition {
  const definition = modelRoleDefinition(id);
  if (!definition) throw new Error(`Unknown model role: ${id}`);
  return definition;
}

export function modelRolesOfKind(kind: ModelRoleKind): ModelRoleDefinition[] {
  return MODEL_ROLES.filter((role) => role.kind === kind);
}

export const TASK_ROLES = modelRolesOfKind("task");

export function isTaskRole(id: string): boolean {
  return modelRoleDefinition(id)?.kind === "task";
}
