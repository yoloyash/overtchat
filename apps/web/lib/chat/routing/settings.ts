import "server-only";
import { and, eq } from "drizzle-orm";
import {
  parseRoutingSettings,
  ROUTING_TIERS,
  routingConfigured,
  type RoutingSettings,
} from "@overtchat/shared";
import { db } from "@/lib/db/client";
import { modelConfigs, userModelPreferences } from "@/lib/db/schema";
import { modelConfigForUser } from "@/lib/db/modelConfigs";

/**
 * Settings are cached in memory per user and thrown away whenever they change.
 * The router reads them on every turn, and a stale copy would silently route
 * to a model an administrator just disabled.
 */
const settingsCache = new Map<string, RoutingSettings>();
/** Bumped on every write; it is part of the decision cache key. */
let settingsEpoch = 0;

export function routingSettingsEpoch(): number {
  return settingsEpoch;
}

export function clearRoutingSettingsCache(userId?: string): void {
  settingsEpoch += 1;
  if (userId) settingsCache.delete(userId);
  else settingsCache.clear();
}

/** A stable short key for the decision cache, without hashing secrets. */
export function routingSettingsKey(settings: RoutingSettings): string {
  return [
    settingsEpoch,
    settings.decisionModelConfigId ?? "-",
    settings.decisionTimeoutMs,
    ROUTING_TIERS.map((tier) => {
      const entry = settings.tiers[tier];
      return entry
        ? `${tier}:${entry.modelConfigId}/${entry.fallbackModelConfigIds.join("+")}`
        : `${tier}:-`;
    }).join(","),
  ].join("|");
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

/**
 * Saves settings for one user. Every model id must name an enabled chat model,
 * so a typo cannot be stored and fail later at request time. A tier with no
 * model is allowed: Auto simply skips it when routing.
 */
export function setRoutingSettings(
  userId: string,
  settings: RoutingSettings,
): RoutingSettingsErrors | null {
  const errors: RoutingSettingsErrors = {};
  const ids = new Set<string>();
  if (settings.decisionModelConfigId) ids.add(settings.decisionModelConfigId);
  for (const tier of ROUTING_TIERS) {
    const entry = settings.tiers[tier];
    if (!entry) continue;
    ids.add(entry.modelConfigId);
    for (const id of entry.fallbackModelConfigIds) ids.add(id);
  }

  for (const id of ids) {
    const row = db
      .select({ id: modelConfigs.id })
      .from(modelConfigs)
      .where(
        and(
          eq(modelConfigs.id, id),
          eq(modelConfigs.enabled, true),
          eq(modelConfigs.modelType, "chat"),
        ),
      )
      .get();
    if (!row) errors[id] = "This model is missing or disabled.";
  }
  if (Object.keys(errors).length > 0) return errors;

  if (settings.decisionModelConfigId) {
    const decisionModel = db
      .select()
      .from(modelConfigs)
      .where(eq(modelConfigs.id, settings.decisionModelConfigId))
      .get();
    if (decisionModel && modelConfigForUser(decisionModel, userId).apiKey === null) {
      errors[settings.decisionModelConfigId] =
        "Add your key for this model before using it as the decision model.";
    }
  }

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
