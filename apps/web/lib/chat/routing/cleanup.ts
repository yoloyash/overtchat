import "server-only";
import { eq } from "drizzle-orm";
import {
  parseRoutingSettings,
  ROUTING_TIERS,
} from "@overtchat/shared";
import { db } from "@/lib/db/client";
import { userModelPreferences } from "@/lib/db/schema";
import { clearRoutingSettingsCache } from "./settings";

/**
 * Removes references to a deleted or unusable model from every user's routing
 * settings, so deleting a model leaves no dangling route or default.
 *
 * - scoring model or default pointing at it → cleared to null
 * - pattern rules pointing at it → the rule is removed
 * - condition rules pointing at it → the condition is removed
 * - legacy tier entries pointing at it → the tier is cleared; a fallback
 *   model is promoted when one remains
 */
export function clearRoutingReferencesForModel(modelId: string): boolean {
  const rows = db
    .select({ userId: userModelPreferences.userId, routing: userModelPreferences.routing })
    .from(userModelPreferences)
    .all();
  let changed = false;

  for (const row of rows) {
    if (!row.routing) continue;
    const settings = parseRoutingSettings(row.routing);
    let dirty = false;

    if (settings.decisionModelConfigId === modelId) {
      settings.decisionModelConfigId = null;
      dirty = true;
    }
    if (settings.defaultModelConfigId === modelId) {
      settings.defaultModelConfigId = null;
      dirty = true;
    }
    if (settings.advancedModelConfigId === modelId) {
      settings.advancedModelConfigId = null;
      settings.advancedModelEnabled = false;
      dirty = true;
    }

    const patterns = settings.patterns.filter(
      (rule) => rule.targetModelConfigId !== modelId,
    );
    if (patterns.length !== settings.patterns.length) {
      settings.patterns = patterns;
      dirty = true;
    }

    const conditions = settings.conditions.filter(
      (condition) => condition.targetModelConfigId !== modelId,
    );
    if (conditions.length !== settings.conditions.length) {
      settings.conditions = conditions;
      dirty = true;
    }

    for (const tier of ROUTING_TIERS) {
      const entry = settings.tiers[tier];
      if (!entry) continue;
      const fallbacks = entry.fallbackModelConfigIds.filter(
        (id) => id !== modelId,
      );
      if (entry.modelConfigId === modelId) {
        settings.tiers[tier] =
          fallbacks.length > 0
            ? {
                modelConfigId: fallbacks[0],
                fallbackModelConfigIds: fallbacks.slice(1),
              }
            : null;
        dirty = true;
      } else if (fallbacks.length !== entry.fallbackModelConfigIds.length) {
        settings.tiers[tier] = {
          modelConfigId: entry.modelConfigId,
          fallbackModelConfigIds: fallbacks,
        };
        dirty = true;
      }
    }

    if (!dirty) continue;
    db.update(userModelPreferences)
      .set({ routing: settings })
      .where(eq(userModelPreferences.userId, row.userId))
      .run();
    changed = true;
  }

  if (changed) clearRoutingSettingsCache();
  return changed;
}
