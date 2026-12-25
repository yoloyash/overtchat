import type { UIMessage } from "ai";
import { isRecord } from "./message-stats";

/** How a router came to its choice. */
export type RoutingRule = "pattern" | "condition" | "default";

/**
 * The model a router chose for a reply, kept on the reply's metadata as
 * `routing`. The label is the model's name at the time, so the reply still
 * says who wrote it once that model is renamed, hidden or gone.
 */
export interface MessageRouting {
  modelConfigId: string;
  modelLabel: string;
  rule: RoutingRule;
}

export function readMessageRouting(
  message: Pick<UIMessage, "metadata">,
): MessageRouting | null {
  if (!isRecord(message.metadata)) return null;
  const routing = message.metadata.routing;
  if (!isRecord(routing)) return null;
  const { modelConfigId, modelLabel, rule } = routing;
  if (typeof modelConfigId !== "string" || !modelConfigId) return null;
  if (typeof modelLabel !== "string" || !modelLabel) return null;
  return {
    modelConfigId,
    modelLabel,
    rule: rule === "pattern" || rule === "condition" ? rule : "default",
  };
}
