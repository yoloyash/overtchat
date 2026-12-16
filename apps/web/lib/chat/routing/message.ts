import type { UIMessage } from "ai";
import {
  ROUTING_DATA_TYPE,
  readRoutingDecision,
  type RoutingDecision,
} from "@overtchat/shared";

/**
 * The decision a reply carries, from its metadata or from the data part that
 * streamed before the first token. Metadata wins: it is written by the server
 * on the reply itself and survives a reload even if a part was dropped.
 */
export function readMessageRouting(
  message: Pick<UIMessage, "metadata" | "parts">,
): RoutingDecision | null {
  const metadata = message.metadata as
    | { routing?: unknown }
    | undefined;
  const fromMetadata = readRoutingDecision(metadata?.routing);
  if (fromMetadata) return fromMetadata;
  for (const part of message.parts) {
    if (part.type !== ROUTING_DATA_TYPE) continue;
    const decision = readRoutingDecision((part as { data?: unknown }).data);
    if (decision) return decision;
  }
  return null;
}
