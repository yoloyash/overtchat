import "server-only";
import { eq } from "drizzle-orm";
import {
  parseRoutingSettings,
  ROUTING_TIERS,
  routingConfigured,
  type RoutingSettings,
} from "@overtchat/shared";
import { db } from "@/lib/db/client";
import { modelConfigs, userModelPreferences } from "@/lib/db/schema";

/**
 * Settings are cached in memory per user and thrown away whenever they change.
 * The router reads them on every turn, and a stale copy would silently route
 * to a model an administrator just disabled. Decisions are never cached: each
 * turn resolves fresh.
 */
const settingsCache = new Map<string, RoutingSettings>();
/** Bumped on every write; exposed to clients so they know settings changed. */
let settingsEpoch = 0;

export function routingSettingsEpoch(): number {
  return settingsEpoch;
}

export function clearRoutingSettingsCache(userId?: string): void {
  settingsEpoch += 1;
  if (userId) settingsCache.delete(userId);
  else settingsCache.clear();
}

/** Reads a user's routing settings. */
export function getRoutingSettings(userId: string): RoutingSettings {
  const cached = settingsCache.get(userId);
  if (cached) return cached;

  const row = db
    .select({ routing: userModelPreferences.routing })
    .from(userModelPreferences)
    .where(eq(userModelPreferences.userId, userId))
    .get();
  const settings = parseRoutingSettings(row?.routing);
  settingsCache.set(userId, settings);
  return settings;
}

export type RoutingSettingsErrors = Record<string, string>;

type TargetRole = "scoring model" | "route target" | "default model";

function validateTarget(
  id: string,
  role: TargetRole,
  errors: RoutingSettingsErrors,
): void {
  const row = db
    .select({
      id: modelConfigs.id,
      enabled: modelConfigs.enabled,
      modelType: modelConfigs.modelType,
      credentialScope: modelConfigs.credentialScope,
      isRouter: modelConfigs.isRouter,
    })
    .from(modelConfigs)
    .where(eq(modelConfigs.id, id))
    .get();

  if (!row) {
    errors[id] = `This ${role} is missing.`;
    return;
  }
  if (row.isRouter) {
    errors[id] = `The router's Auto entry cannot be used as a ${role}.`;
    return;
  }
  if (row.modelType !== "chat") {
    errors[id] = "Image models cannot be used in routing.";
    return;
  }
  if (row.credentialScope && row.credentialScope !== "shared") {
    errors[id] = "Per-user models cannot be used in routing.";
    return;
  }
  if (!row.enabled) {
    errors[id] = `This ${role} is disabled.`;
  }
}

/**
 * Saves settings for one user. Every model id must name an enabled, shared
 * chat model — image models, per-user models, and the Auto/router entry itself
 * are rejected as scoring model, route targets, and default model. A tier with
 * no model is allowed for older clients; the resolver does not use tiers.
 */
export function setRoutingSettings(
  userId: string,
  settings: RoutingSettings,
): RoutingSettingsErrors | null {
  const errors: RoutingSettingsErrors = {};
  const targets = new Set<string>();

  if (settings.decisionModelConfigId) {
    targets.add(settings.decisionModelConfigId);
  }
  if (settings.defaultModelConfigId) {
    targets.add(settings.defaultModelConfigId);
  }
  for (const pattern of settings.patterns) {
    targets.add(pattern.targetModelConfigId);
  }
  for (const condition of settings.conditions) {
    if (condition.targetModelConfigId) targets.add(condition.targetModelConfigId);
  }
  if (
    settings.advancedModelEnabled &&
    settings.advancedModelConfigId
  ) {
    targets.add(settings.advancedModelConfigId);
  }
  for (const tier of ROUTING_TIERS) {
    const entry = settings.tiers[tier];
    if (!entry) continue;
    targets.add(entry.modelConfigId);
    for (const id of entry.fallbackModelConfigIds) targets.add(id);
  }

  for (const id of targets) {
    const role: TargetRole =
      id === settings.decisionModelConfigId
        ? "scoring model"
        : id === settings.defaultModelConfigId
          ? "default model"
          : "route target";
    validateTarget(id, role, errors);
  }

  if (settings.decisionModelConfigId) {
    const decisionRow = db
      .select()
      .from(modelConfigs)
      .where(eq(modelConfigs.id, settings.decisionModelConfigId))
      .get();
    if (decisionRow) {
      if (decisionRow.isRouter) {
        errors[decisionRow.id] =
          "The router's Auto entry cannot be used as the scoring model.";
      } else if (decisionRow.modelType !== "chat") {
        errors[decisionRow.id] = "Image models cannot be used as the scoring model.";
      } else if (
        decisionRow.credentialScope &&
        decisionRow.credentialScope !== "shared"
      ) {
        errors[decisionRow.id] =
          "The scoring model must use a shared connection.";
      } else if (decisionRow.apiKey === null) {
        errors[decisionRow.id] =
          "Add a key for this model before using it as the scoring model.";
      } else if (!decisionRow.enabled) {
        errors[decisionRow.id] = "The scoring model is disabled.";
      }
    }
  }

  const patternIds = new Set<string>();
  for (const pattern of settings.patterns) {
    if (patternIds.has(pattern.id)) {
      errors.patterns = "Pattern rule ids must be unique.";
      break;
    }
    patternIds.add(pattern.id);
  }
  const conditionIds = new Set<string>();
  for (const condition of settings.conditions) {
    if (conditionIds.has(condition.id)) {
      errors.conditions = "Condition ids must be unique.";
      break;
    }
    conditionIds.add(condition.id);
  }

  if (Object.keys(errors).length > 0) return errors;

  db.insert(userModelPreferences)
    .values({ userId, routing: settings })
    .onConflictDoUpdate({
      target: userModelPreferences.userId,
      set: { routing: settings },
    })
    .run();
  clearRoutingSettingsCache(userId);
  return null;
}

/** Whether this user can route at all. */
export function userRoutesWithAuto(userId: string): boolean {
  const settings = getRoutingSettings(userId);
  return settings.enabled && routingConfigured(settings);
}
