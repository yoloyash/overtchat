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
import type {
  AdminModelConfig,
  AdminModelUserCredential,
  ModelConfigInput,
  ModelUserCredentialInput,
} from "@/lib/model-config/schema";
import { readReasoningOverride } from "@/lib/model-config/reasoning-override";
import { removeModelFromRouters } from "@/lib/db/modelRouters";
import { defaultImageModel } from "@overtchat/shared/admin-settings";

export type { ModelConfigInput };
export type ModelConfigRow = typeof modelConfigs.$inferSelect;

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
    imageDefault: row.imageDefault,
    imageModelId: row.imageModelId,
    credentialScope: row.credentialScope,
    ...(row.router ? { router: row.router } : {}),
    sortOrder: row.sortOrder,
  };
}

export async function listModelConfigs(): Promise<ModelConfigRow[]> {
  return db
    .select()
    .from(modelConfigs)
    .orderBy(asc(modelConfigs.sortOrder), asc(modelConfigs.label));
}

/**
 * Save a complete order atomically, rejecting lists from an outdated catalog.
 * A client that is not shown routers orders the models alone; each router
 * then keeps its place in the list.
 */
export function reorderModelConfigs(modelIds: string[]): boolean {
  return db.transaction((tx) => {
    const current = tx
      .select({ id: modelConfigs.id, router: modelConfigs.router })
      .from(modelConfigs)
      .orderBy(asc(modelConfigs.sortOrder), asc(modelConfigs.label))
      .all();
    const ids = new Set(modelIds);
    if (ids.size !== modelIds.length) return false;
    const listed = current.some((row) => row.router && ids.has(row.id))
      ? current
      : current.filter((row) => !row.router);
    if (listed.length !== ids.size || listed.some((row) => !ids.has(row.id)))
      return false;
    if (listed.length !== current.length) {
      const models = [...modelIds];
      modelIds = current.map((row) => (row.router ? row.id : models.shift()!));
    }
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

export function getTaskModelConfig(): ModelConfigRow | null {
  return (
    db
      .select()
      .from(modelConfigs)
      .where(
        and(
          eq(modelConfigs.taskModel, true),
          eq(modelConfigs.modelType, "chat"),
        ),
      )
      .limit(1)
      .get() ?? null
  );
}

export type SetTaskModelResult =
  | { status: "updated"; modelConfig: ModelConfigRow | null }
  | { status: "not_found" }
  | { status: "per_user" };

export function setTaskModelConfig(id: string | null): SetTaskModelResult {
  return db.transaction((tx) => {
    const target = id
      ? tx
          .select()
          .from(modelConfigs)
          .where(eq(modelConfigs.id, id))
          .limit(1)
          .get()
      : null;
    if (id && (!target || target.modelType === "image" || target.router))
      return { status: "not_found" };
    // Task work (titles) has no single user to bill, so it needs a shared connection.
    if (target?.credentialScope === "user") return { status: "per_user" };

    tx.update(modelConfigs)
      .set({ taskModel: false, updatedAt: new Date() })
      .where(eq(modelConfigs.taskModel, true))
      .run();

    if (!target) return { status: "updated", modelConfig: null };

    const updated = tx
      .update(modelConfigs)
      .set({ taskModel: true, updatedAt: new Date() })
      .where(eq(modelConfigs.id, target.id))
      .returning()
      .get();
    return updated
      ? { status: "updated", modelConfig: updated }
      : { status: "not_found" };
  });
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * An enabled image model saved while none is marked becomes the default, so
 * the default stays put when the list is reordered or another one is enabled.
 */
function markFirstImageDefault(tx: Tx, row: ModelConfigRow): ModelConfigRow {
  if (row.modelType !== "image" || !row.enabled) return row;
  const marked = tx
    .select({ id: modelConfigs.id })
    .from(modelConfigs)
    .where(eq(modelConfigs.imageDefault, true))
    .get();
  if (marked) return row;
  return tx
    .update(modelConfigs)
    .set({ imageDefault: true })
    .where(eq(modelConfigs.id, row.id))
    .returning()
    .get();
}

/**
 * A chat model's image model as it is saved: one that is not an image model,
 * or no longer exists, is saved as none. Undefined leaves the stored one.
 */
function savedImageModelId(
  tx: Tx,
  id: string | null | undefined,
): string | null | undefined {
  if (!id) return id;
  const target = tx
    .select({ modelType: modelConfigs.modelType })
    .from(modelConfigs)
    .where(eq(modelConfigs.id, id))
    .get();
  return target?.modelType === "image" ? id : null;
}

/** Chat models that preferred this image model follow the default again. */
function clearImageModelChoices(tx: Tx, imageModelId: string): void {
  tx.update(modelConfigs)
    .set({ imageModelId: null })
    .where(eq(modelConfigs.imageModelId, imageModelId))
    .run();
}

export async function createModelConfig(
  input: ModelConfigInput,
): Promise<ModelConfigRow> {
  return db.transaction((tx) =>
    markFirstImageDefault(
      tx,
      tx
        .insert(modelConfigs)
        .values({
          id: crypto.randomUUID(),
          ...input,
          imageModelId: savedImageModelId(tx, input.imageModelId),
          sortOrder:
            (tx
              .select({ last: max(modelConfigs.sortOrder) })
              .from(modelConfigs)
              .get()?.last ?? -1) + 1,
        })
        .returning()
        .get(),
    ),
  );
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
          imageModelId: savedImageModelId(tx, input.imageModelId),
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
  return db.transaction((tx) => {
    const existing = tx
      .select({ router: modelConfigs.router })
      .from(modelConfigs)
      .where(eq(modelConfigs.id, id))
      .get();
    // A router is saved through `updateModelRouter`, never as a model.
    if (!existing || existing.router) return null;
    // A router sends turns to chat models, so one that becomes an image model
    // leaves its routers as a deleted model would.
    if (input.modelType === "image") removeModelFromRouters(tx, id);
    // A model that is no longer an image model cannot be one's image model.
    else clearImageModelChoices(tx, id);
    const updated = tx
      .update(modelConfigs)
      .set({
        ...input,
        ...(input.modelType === "image" || input.credentialScope === "user"
          ? { taskModel: false }
          : {}),
        ...(input.modelType === "image" ? {} : { imageDefault: false }),
        // An image model that becomes a chat model cannot name itself.
        imageModelId: savedImageModelId(
          tx,
          input.imageModelId === id ? null : input.imageModelId,
        ),
        updatedAt: new Date(),
      })
      .where(eq(modelConfigs.id, id))
      .returning()
      .get();
    return updated ? markFirstImageDefault(tx, updated) : null;
  });
}

/** The image models chats can use, the default first, then in list order. */
export function listImageModelConfigs(): ModelConfigRow[] {
  const enabled = db
    .select()
    .from(modelConfigs)
    .where(
      and(eq(modelConfigs.modelType, "image"), eq(modelConfigs.enabled, true)),
    )
    .orderBy(asc(modelConfigs.sortOrder), asc(modelConfigs.label))
    .all();
  const first = defaultImageModel(enabled);
  return first ? [first, ...enabled.filter((row) => row !== first)] : [];
}

export type SetDefaultImageModelResult =
  | { status: "updated"; modelConfig: ModelConfigRow }
  | { status: "not_found" }
  | { status: "disabled" };

/** Marks the image model chats use when nothing else names one. */
export function setDefaultImageModelConfig(
  id: string,
): SetDefaultImageModelResult {
  return db.transaction((tx) => {
    const target = tx
      .select()
      .from(modelConfigs)
      .where(eq(modelConfigs.id, id))
      .limit(1)
      .get();
    if (!target || target.modelType !== "image") return { status: "not_found" };
    if (!target.enabled) return { status: "disabled" };

    tx.update(modelConfigs)
      .set({ imageDefault: false, updatedAt: new Date() })
      .where(eq(modelConfigs.imageDefault, true))
      .run();
    const updated = tx
      .update(modelConfigs)
      .set({ imageDefault: true, updatedAt: new Date() })
      .where(eq(modelConfigs.id, target.id))
      .returning()
      .get();
    return updated
      ? { status: "updated", modelConfig: updated }
      : { status: "not_found" };
  });
}

export async function deleteModelConfig(id: string): Promise<void> {
  db.transaction((tx) => {
    removeModelFromRouters(tx, id);
    clearImageModelChoices(tx, id);
    tx.delete(modelConfigs).where(eq(modelConfigs.id, id)).run();
  });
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
