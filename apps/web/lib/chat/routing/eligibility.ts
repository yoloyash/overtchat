import "server-only";
import type { ModelConfigRow } from "@/lib/db/modelConfigs";
import {
  resolveModelCapabilities,
  resolveModelContextWindow,
} from "@/lib/providers/server/model-catalog";

export interface RoutingNeeds {
  tools: boolean;
  vision: boolean;
  estimatedInputTokens: number;
}

/**
 * Whether a model can be chosen for this request. Routing targets are shared
 * chat models: the router never points at an image model, a per-user model,
 * or the synthetic router row itself.
 *
 * The router only chooses from models that pass eligibility, so a rule that
 * points at a model that cannot take images, call tools, or hold the
 * conversation falls back to the default rather than failing the turn.
 */
export function eligibility(
  row: ModelConfigRow,
  userId: string,
  needs: RoutingNeeds,
): { eligible: true } | { eligible: false; reason: string } {
  if (!row.enabled) return { eligible: false, reason: "disabled" };
  if (row.modelType !== "chat") return { eligible: false, reason: "not a chat model" };
  if (row.isRouter) return { eligible: false, reason: "router entry" };
  if (row.credentialScope && row.credentialScope !== "shared") {
    return { eligible: false, reason: "per-user model" };
  }
  if (needs.tools && row.toolCallingEnabled === false) {
    return { eligible: false, reason: "no tools" };
  }
  const capabilities = resolveModelCapabilities(
    row.discoveredCapabilities,
    row.providerId,
    row.model,
    row.reasoningOverride,
  );
  if (needs.vision && !capabilities?.inputModalities?.includes("image")) {
    return { eligible: false, reason: "no vision" };
  }
  const contextWindow = resolveModelContextWindow(
    row.contextWindow,
    row.discoveredContextWindow,
    row.providerId,
    row.model,
  );
  if (
    typeof contextWindow === "number" &&
    contextWindow < needs.estimatedInputTokens + 8192
  ) {
    return { eligible: false, reason: "context too small" };
  }
  return { eligible: true };
}
