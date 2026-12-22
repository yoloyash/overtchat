import "server-only";
import { eq, isNotNull, max } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { modelConfigs } from "@/lib/db/schema";
import {
  routerModelIds,
  type ModelRouterConfig,
  type ModelRouterInput,
} from "@/lib/model-config/router";

type ModelConfigRow = typeof modelConfigs.$inferSelect;
type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * A router has no connection of its own. These fill the columns a model row
 * must have, and nothing ever sends a request with them.
 */
const ROUTER_PLACEHOLDERS = {
  modelType: "chat",
  providerId: "custom",
  apiFormat: "openai-chat",
  baseUrl: "",
  apiKey: null,
  model: "router",
  credentialScope: "shared",
  taskModel: false,
} as const;

export type SaveModelRouterResult =
  | { status: "saved"; modelConfig: ModelConfigRow }
  | { status: "not_found" }
  | { status: "invalid"; error: string };

/**
 * A router sends turns to chat models and has one score its conditions. It
 * cannot name another router: that one would route the turn, or the scoring
 * call, all over again.
 */
function invalidRouterModel(tx: Tx, router: ModelRouterConfig): string | null {
  for (const id of routerModelIds(router)) {
    const row = tx
      .select({
        modelType: modelConfigs.modelType,
        router: modelConfigs.router,
      })
      .from(modelConfigs)
      .where(eq(modelConfigs.id, id))
      .get();
    if (!row) return "A model this router uses no longer exists";
    if (row.modelType !== "chat") return "A router can only use chat models";
    if (row.router) return "A router cannot use another router";
  }
  return null;
}

export function createModelRouter(
  input: ModelRouterInput,
): SaveModelRouterResult {
  return db.transaction((tx) => {
    const error = invalidRouterModel(tx, input.router);
    if (error) return { status: "invalid", error };
    const modelConfig = tx
      .insert(modelConfigs)
      .values({
        id: crypto.randomUUID(),
        ...ROUTER_PLACEHOLDERS,
        label: input.label,
        enabled: input.enabled,
        router: input.router,
        sortOrder:
          (tx
            .select({ last: max(modelConfigs.sortOrder) })
            .from(modelConfigs)
            .get()?.last ?? -1) + 1,
      })
      .returning()
      .get();
    return { status: "saved", modelConfig };
  });
}

export function updateModelRouter(
  id: string,
  input: ModelRouterInput,
): SaveModelRouterResult {
  return db.transaction((tx) => {
    const existing = tx
      .select({ router: modelConfigs.router })
      .from(modelConfigs)
      .where(eq(modelConfigs.id, id))
      .get();
    if (!existing?.router) return { status: "not_found" };
    // A router that is switched off sends nothing anywhere, so it can be
    // saved, and switched off, while a model it names is gone.
    const error = input.enabled ? invalidRouterModel(tx, input.router) : null;
    if (error) return { status: "invalid", error };
    const modelConfig = tx
      .update(modelConfigs)
      .set({
        label: input.label,
        enabled: input.enabled,
        router: input.router,
        updatedAt: new Date(),
      })
      .where(eq(modelConfigs.id, id))
      .returning()
      .get();
    return modelConfig
      ? { status: "saved", modelConfig }
      : { status: "not_found" };
  });
}

/**
 * Takes a model that is going away out of every router. The routes to it go.
 * A router keeps naming it as its default or its scoring model, so the editor
 * can say what is missing: without a scoring model the conditions are not
 * scored and their turns go to the default, and without a default the router
 * has nowhere left to send a turn, so it is switched off until an
 * administrator gives it one.
 */
export function removeModelFromRouters(tx: Tx, modelConfigId: string): void {
  const routers = tx
    .select({ id: modelConfigs.id, router: modelConfigs.router })
    .from(modelConfigs)
    .where(isNotNull(modelConfigs.router))
    .all();
  for (const { id, router } of routers) {
    if (!router || !routerModelIds(router).includes(modelConfigId)) continue;
    const next: ModelRouterConfig = {
      ...router,
      patterns: router.patterns.filter(
        (route) => route.modelConfigId !== modelConfigId,
      ),
      conditions: router.conditions.filter(
        (route) => route.modelConfigId !== modelConfigId,
      ),
    };
    // Nothing to score without conditions, so nothing to keep either.
    if (next.conditions.length === 0) next.scoring = null;
    tx.update(modelConfigs)
      .set({
        router: next,
        ...(router.defaultModelConfigId === modelConfigId
          ? { enabled: false }
          : {}),
        updatedAt: new Date(),
      })
      .where(eq(modelConfigs.id, id))
      .run();
  }
}
