import "server-only";
import { and, asc, eq, max } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { modelConfigs, modelConfigUserCredentials } from "@/lib/db/schema";
import { getProvider } from "@/lib/providers/catalog";
import {
  catalogImagePricingFor,
  catalogPricingFor,
  resolveModelCapabilities,
  resolveModelContextWindow,
} from "@/lib/providers/server/model-catalog";
import { ROUTER_MODEL_CONFIG_ID } from "@overtchat/shared";
import { clearRoutingReferencesForModel } from "@/lib/chat/routing/cleanup";
import type {
  AdminModelConfig,
  AdminModelUserCredential,
  ModelConfigInput,
  ModelUserCredentialInput,
} from "@/lib/model-config/schema";
import { readReasoningOverride } from "@/lib/model-config/reasoning-override";
import {
  LEGACY_TASK_MODEL_ROLE,
  assignModelRole,
  clearRoleAssignmentsForModel,
} from "@/lib/db/modelRoleAssignments";
import { modelRole } from "@/lib/model-config/roles";

export type { ModelConfigInput };
export type ModelConfigRow = typeof modelConfigs.$inferSelect;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Makes sure the synthetic Auto/router row exists. The migration seeds it;
 * this also repairs a database whose model list was cleared, so Auto can still
 * be chosen and set as a default.
 */
export function ensureRouterModelConfig(tx?: Tx): ModelConfigRow {
  const handle = tx ?? db;
  const existing = handle
    .select()
    .from(modelConfigs)
    .where(eq(modelConfigs.id, ROUTER_MODEL_CONFIG_ID))
    .get();
  if (existing) return existing;
  return handle
    .insert(modelConfigs)
    .values({
      id: ROUTER_MODEL_CONFIG_ID,
      label: "Auto",
      modelType: "chat",
      providerId: "custom",
      apiFormat: "openai-chat",
      baseUrl: "http://router.local/v1",
      apiKey: null,
      model: "router",
      toolCallingEnabled: false,
      enabled: true,
      taskModel: false,
      credentialScope: "shared",
      isRouter: true,
      sortOrder: -1,
    })
    .returning()
    .get();
}

export function toAdminModelConfig(row: ModelConfigRow): AdminModelConfig {
  return {
    id: row.id,
    modelType: row.modelType,
    label: row.label,
    providerId: row.providerId,
    displayProvider: getProvider(row.providerId).label,
    apiFormat: row.apiFormat,
    baseUrl: row.baseUrl,
    apiKey: row.apiKey,
    headers: row.headers,
    updatedAt: row.updatedAt.getTime(),
    model: row.model,
    pricing: row.pricing,
    catalogPricing:
      (row.modelType === "image"
        ? catalogImagePricingFor(row.providerId, row.model)
        : catalogPricingFor(row.providerId, row.model)) ?? null,
    contextWindow: row.contextWindow,
    discoveredContextWindow: row.discoveredContextWindow,
    discoveredCapabilities: row.discoveredCapabilities,
    reasoningOverride: readReasoningOverride(row.reasoningOverride),
    resolvedContextWindow: resolveModelContextWindow(
      row.contextWindow,
      row.discoveredContextWindow,
      row.providerId,
      row.model,
    ),
    resolvedCapabilities: resolveModelCapabilities(
      row.discoveredCapabilities,
      row.providerId,
      row.model,
      row.reasoningOverride,
    ),
    systemPrompt: row.systemPrompt,
    providerOptions: row.providerOptions,
    toolCallingEnabled: row.toolCallingEnabled,
    enabled: row.enabled,
    taskModel: row.taskModel,
    ...(row.isRouter ? { isRouter: true } : {}),
    credentialScope: row.credentialScope,
    sortOrder: row.sortOrder,
  };
}

export async function listModelConfigs(): Promise<ModelConfigRow[]> {
  return db
    .select()
    .from(modelConfigs)
    .orderBy(asc(modelConfigs.sortOrder), asc(modelConfigs.label));
}

/** Save a complete order atomically, rejecting lists from an outdated catalog. */
export function reorderModelConfigs(modelIds: string[]): boolean {
  return db.transaction((tx) => {
    const current = tx.select({ id: modelConfigs.id }).from(modelConfigs).all();
    const ids = new Set(modelIds);
    if (
      ids.size !== modelIds.length ||
      current.length !== ids.size ||
      current.some((model) => !ids.has(model.id))
    )
      return false;
    modelIds.forEach((id, sortOrder) => {
      tx.update(modelConfigs)
        .set({ sortOrder })
        .where(eq(modelConfigs.id, id))
        .run();
    });
    return true;
  });
}

export async function getModelConfig(
  id: string,
): Promise<ModelConfigRow | null> {
  const [row] = await db
    .select()
    .from(modelConfigs)
    .where(eq(modelConfigs.id, id))
    .limit(1);
  return row ?? null;
}

export type SetTaskModelResult =
  | { status: "updated"; modelConfig: ModelConfigRow | null }
  | { status: "not_found" }
  | { status: "per_user" };

/**
 * Kept for clients that still write the task model this way. The role
 * registry is the source of truth, and `model_configs.task_model` follows it.
 */
export function setTaskModelConfig(id: string | null): SetTaskModelResult {
  return assignModelRole(modelRole(LEGACY_TASK_MODEL_ROLE), id);
}

export async function createModelConfig(
  input: ModelConfigInput,
): Promise<ModelConfigRow> {
  return db.transaction((tx) => {
    if (input.modelType === "image" && input.enabled) {
      tx.update(modelConfigs)
        .set({ enabled: false, updatedAt: new Date() })
        .where(
          and(
            eq(modelConfigs.modelType, "image"),
            eq(modelConfigs.enabled, true),
          ),
        )
        .run();
    }
    return tx
      .insert(modelConfigs)
      .values({
        id: crypto.randomUUID(),
        ...input,
        isRouter: false,
        sortOrder:
          (tx
            .select({ last: max(modelConfigs.sortOrder) })
            .from(modelConfigs)
            .get()?.last ?? -1) + 1,
      })
      .returning()
      .get();
  });
}

/**
 * Adds several chat models as one change: all are saved or none, in the given
 * order after the models already listed.
 */
export function createModelConfigs(inputs: ModelConfigInput[]): ModelConfigRow[] {
  return db.transaction((tx) => {
    const last =
      tx.select({ last: max(modelConfigs.sortOrder) }).from(modelConfigs).get()
        ?.last ?? -1;
    return inputs.map((input, index) =>
      tx
        .insert(modelConfigs)
        .values({
          id: crypto.randomUUID(),
          ...input,
          isRouter: false,
          sortOrder: last + 1 + index,
        })
        .returning()
        .get(),
    );
  });
}

export async function updateModelConfig(
  id: string,
  input: ModelConfigInput,
): Promise<ModelConfigRow | null> {
  let previousScope: string | null = null;
  const updated = db.transaction((tx): ModelConfigRow | null => {
    const existing = tx
      .select()
      .from(modelConfigs)
      .where(eq(modelConfigs.id, id))
      .get();
    if (!existing || existing.isRouter) return null;
    previousScope = existing.credentialScope;
    if (input.modelType === "image" && input.enabled) {
      tx.update(modelConfigs)
        .set({ enabled: false, updatedAt: new Date() })
        .where(
          and(
            eq(modelConfigs.modelType, "image"),
            eq(modelConfigs.enabled, true),
          ),
        )
        .run();
    }
    // An image model or one per user cannot serve any role, so nothing may go
    // on pointing at it.
    const credentialScope = input.credentialScope ?? existing.credentialScope;
    if (input.modelType === "image" || credentialScope === "user") {
      clearRoleAssignmentsForModel(id, tx);
    }
    return (
      tx
        .update(modelConfigs)
        .set({
          ...input,
          isRouter: false,
          ...(input.modelType === "image" || credentialScope !== "shared"
            ? { taskModel: false }
            : {}),
          updatedAt: new Date(),
        })
        .where(eq(modelConfigs.id, id))
        .returning()
        .get() ?? null
    );
  });
  // Routing references to a model that stopped being usable are cleared too.
  if (
    updated &&
    previousScope !== null &&
    (updated.modelType === "image" ||
      updated.credentialScope !== "shared" ||
      updated.enabled === false)
  ) {
    clearRoutingReferencesForModel(id);
  }
  return updated;
}

export function getImageModelConfig(): ModelConfigRow | null {
  return (
    db
      .select()
      .from(modelConfigs)
      .where(
        and(
          eq(modelConfigs.modelType, "image"),
          eq(modelConfigs.enabled, true),
        ),
      )
      .limit(1)
      .get() ?? null
  );
}

export async function deleteModelConfig(id: string): Promise<void> {
  // The synthetic Auto row is managed by the router and cannot be deleted.
  if (id === ROUTER_MODEL_CONFIG_ID) return;
  await db.delete(modelConfigs).where(eq(modelConfigs.id, id));
  clearRoutingReferencesForModel(id);
}

// --- per-user credentials --------------------------------------------------

/**
 * The connection `userId` chats with on `row`: the row itself for a shared
 * model. On a per-user model, that person's own key and base URL take over;
 * whatever they have not set falls back to the model's own.
 */
export function modelConfigForUser<T extends ModelConfigRow>(
  row: T,
  userId: string,
): T {
  if (row.credentialScope !== "user") return row;
  const credential = getModelUserCredential(row.id, userId);
  if (!credential) return row;
  return {
    ...row,
    apiKey: credential.apiKey ?? row.apiKey,
    baseUrl: credential.baseUrl ?? row.baseUrl,
  };
}

export function getModelUserCredential(modelConfigId: string, userId: string) {
  return (
    db
      .select()
      .from(modelConfigUserCredentials)
      .where(
        and(
          eq(modelConfigUserCredentials.modelConfigId, modelConfigId),
          eq(modelConfigUserCredentials.userId, userId),
        ),
      )
      .get() ?? null
  );
}

function toAdminModelUserCredential(
  row: typeof modelConfigUserCredentials.$inferSelect,
): AdminModelUserCredential {
  return {
    userId: row.userId,
    apiKey: row.apiKey,
    baseUrl: row.baseUrl,
    updatedAt: row.updatedAt.getTime(),
  };
}

export function listModelUserCredentials(
  modelConfigId: string,
): AdminModelUserCredential[] {
  return db
    .select()
    .from(modelConfigUserCredentials)
    .where(eq(modelConfigUserCredentials.modelConfigId, modelConfigId))
    .all()
    .map(toAdminModelUserCredential);
}

export function setModelUserCredential(
  modelConfigId: string,
  userId: string,
  input: ModelUserCredentialInput,
): AdminModelUserCredential {
  const now = new Date();
  const row = db
    .insert(modelConfigUserCredentials)
    .values({ modelConfigId, userId, ...input, apiKey: input.apiKey ?? null })
    .onConflictDoUpdate({
      target: [
        modelConfigUserCredentials.modelConfigId,
        modelConfigUserCredentials.userId,
      ],
      set: { ...input, updatedAt: now },
    })
    .returning()
    .get();
  return toAdminModelUserCredential(row);
}

export function deleteModelUserCredential(
  modelConfigId: string,
  userId: string,
): boolean {
  return (
    db
      .delete(modelConfigUserCredentials)
      .where(
        and(
          eq(modelConfigUserCredentials.modelConfigId, modelConfigId),
          eq(modelConfigUserCredentials.userId, userId),
        ),
      )
      .run().changes > 0
  );
}
