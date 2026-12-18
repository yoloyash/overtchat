import "server-only";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { modelConfigs, modelRoleAssignments } from "@/lib/db/schema";
import type { ModelConfigRow } from "@/lib/db/modelConfigs";
import {
  modelRoleDefinition,
  type ModelRoleDefinition,
  type ModelRoleId,
  type ModelRoleKind,
} from "@/lib/model-config/roles";

/**
 * The only role backed by the legacy `model_configs.task_model` boolean.
 * Bundled clients read `taskModel` from the model list and write it through
 * `PUT /api/model-configs/task-model`, so that one role keeps the column in
 * step. Other task roles have no column of their own.
 */
export const LEGACY_TASK_MODEL_ROLE: ModelRoleId = "title";

export interface RoleAssignment {
  role: ModelRoleId;
  kind: ModelRoleKind;
  modelConfigId: string;
  modelConfig: ModelConfigRow;
}

export type AssignRoleResult =
  | { status: "updated"; modelConfig: ModelConfigRow | null }
  | { status: "not_found" }
  | { status: "per_user" };

export type SetRoleModelResult = AssignRoleResult | { status: "unknown_role" };

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

function selectAssignedModel(role: string) {
  return db
    .select({ model: modelConfigs })
    .from(modelRoleAssignments)
    .innerJoin(
      modelConfigs,
      eq(modelConfigs.id, modelRoleAssignments.modelConfigId),
    )
    .where(eq(modelRoleAssignments.role, role))
    .limit(1)
    .get();
}

/**
 * Resolves a role to the model it runs on, or null when the role points at
 * nothing usable. A task role keeps its model while it is hidden from the chat
 * picker, which is how a dedicated title model stays out of the list; a tier
 * has to be enabled, since a disabled model cannot answer a chat at all.
 *
 * Unknown persisted roles resolve to null rather than throwing.
 */
export function getRoleModelConfig(role: string): ModelConfigRow | null {
  const definition = modelRoleDefinition(role);
  if (!definition) return null;
  const model = selectAssignedModel(definition.id)?.model ?? null;
  if (!model || model.modelType !== "chat" || model.isRouter) return null;
  return model;
}

/** Every known role that points at a model; unknown persisted roles are skipped. */
export function listRoleAssignments(): RoleAssignment[] {
  const rows = db
    .select({ role: modelRoleAssignments.role, model: modelConfigs })
    .from(modelRoleAssignments)
    .innerJoin(
      modelConfigs,
      eq(modelConfigs.id, modelRoleAssignments.modelConfigId),
    )
    .all();
  const assignments: RoleAssignment[] = [];
  for (const row of rows) {
    const definition = modelRoleDefinition(row.role);
    if (!definition || row.model.isRouter) continue;
    assignments.push({
      role: definition.id,
      kind: definition.kind,
      modelConfigId: row.model.id,
      modelConfig: row.model,
    });
  }
  return assignments;
}

/** Role id → model config id, for every known role that is assigned. */
export function roleAssignmentIds(): Partial<Record<ModelRoleId, string>> {
  const ids: Partial<Record<ModelRoleId, string>> = {};
  for (const assignment of listRoleAssignments()) {
    ids[assignment.role] = assignment.modelConfigId;
  }
  return ids;
}

/**
 * Points a role at a model, or clears it when `id` is null. One transaction,
 * touching only that role's row: clearing a tier leaves the title role alone,
 * and clearing the title leaves every tier alone.
 */
export function setRoleModelConfig(
  role: string,
  id: string | null,
): SetRoleModelResult {
  const definition = modelRoleDefinition(role);
  if (!definition) return { status: "unknown_role" };
  return assignModelRole(definition, id);
}

/** The same, for a caller that already holds a known role definition. */
export function assignModelRole(
  definition: ModelRoleDefinition,
  id: string | null,
): AssignRoleResult {
  return db.transaction((tx) => {
    const target = id
      ? (tx
          .select()
          .from(modelConfigs)
          .where(eq(modelConfigs.id, id))
          .limit(1)
          .get() ?? null)
      : null;
    // The synthetic Auto/router row is never a role target.
    if (id && (!target || target.modelType !== "chat" || target.isRouter)) {
      return { status: "not_found" };
    }
    // Automated work (titles, tiers) has no single user to bill, so it needs a
    // shared connection.
    if (target?.credentialScope === "user") return { status: "per_user" };

    if (!target) {
      tx.delete(modelRoleAssignments)
        .where(eq(modelRoleAssignments.role, definition.id))
        .run();
      mirrorLegacyTaskModel(tx, definition.id, null);
      return { status: "updated", modelConfig: null };
    }

    tx.insert(modelRoleAssignments)
      .values({
        role: definition.id,
        modelConfigId: target.id,
        updatedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: modelRoleAssignments.role,
        set: { modelConfigId: target.id, updatedAt: new Date() },
      })
      .run();
    mirrorLegacyTaskModel(tx, definition.id, target.id);
    // Read the row back so the caller sees the projection it just wrote.
    const updated =
      tx
        .select()
        .from(modelConfigs)
        .where(eq(modelConfigs.id, target.id))
        .limit(1)
        .get() ?? target;
    return { status: "updated", modelConfig: updated };
  });
}

/**
 * Keeps `model_configs.task_model` equal to the `title` role, in the same
 * transaction as the assignment. The column is a projection for clients that
 * still read and write `taskModel`, not a second source of truth.
 */
function mirrorLegacyTaskModel(
  tx: Tx,
  role: ModelRoleId,
  modelConfigId: string | null,
): void {
  if (role !== LEGACY_TASK_MODEL_ROLE) return;
  tx.update(modelConfigs)
    .set({ taskModel: false, updatedAt: new Date() })
    .where(eq(modelConfigs.taskModel, true))
    .run();
  if (!modelConfigId) return;
  tx.update(modelConfigs)
    .set({ taskModel: true, updatedAt: new Date() })
    .where(eq(modelConfigs.id, modelConfigId))
    .run();
}

/**
 * Removes every role assignment pointing at a model. Used when a model stops
 * being able to serve a role at all (an image model, or one per user);
 * deletion is handled by the foreign key's cascade.
 */
export function clearRoleAssignmentsForModel(
  modelConfigId: string,
  tx?: Tx,
): void {
  (tx ?? db)
    .delete(modelRoleAssignments)
    .where(eq(modelRoleAssignments.modelConfigId, modelConfigId))
    .run();
}
