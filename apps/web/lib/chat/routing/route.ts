import "server-only";
import type { UIMessage } from "ai";
import type { MessageRouting } from "@overtchat/shared";
import {
  listModelConfigs,
  modelConfigForUser,
  type ModelConfigRow,
} from "@/lib/db/modelConfigs";
import { resolveModelCapabilities } from "@/lib/providers/server/model-catalog";
import { resolveRoute, type RouterMessage } from "./resolve";
import { scoreConditions, type RouterScoringUsage } from "./score";

export interface RoutedTurn {
  /** The model that answers, on the connection this user chats with. */
  modelConfig: ModelConfigRow;
  routing: MessageRouting;
  /** What scoring the conditions spent, when they were scored. */
  usage: RouterScoringUsage | null;
}

function messageText(message: UIMessage): string {
  return message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n")
    .trim();
}

function routerConversation(messages: readonly UIMessage[]): RouterMessage[] {
  return messages.flatMap((message): RouterMessage[] => {
    if (message.role !== "user" && message.role !== "assistant") return [];
    const text = messageText(message);
    return text ? [{ role: message.role, text }] : [];
  });
}

function takesImages(row: ModelConfigRow): boolean {
  const capabilities = resolveModelCapabilities(
    row.discoveredCapabilities,
    row.providerId,
    row.model,
    row.reasoningOverride,
  );
  return capabilities?.inputModalities
    ? capabilities.inputModalities.includes("image")
    : capabilities?.attachment !== false;
}

/**
 * Resolves the model a router sends this turn to. `messages` is the
 * conversation up to the message being answered, so an edit or a regenerated
 * reply is routed on the branch the model will see.
 *
 * `needsTools` is set when the turn asks for something only a model with tool
 * calling can do. `keep` is an earlier choice to stay on when this router
 * still answers with its model, as when a reply is continued. `defaultOnly` skips the routes,
 * for work that is not a question to route, such as compaction.
 *
 * Null when the router has no model left to send the turn to.
 */
export async function routeTurn({
  router,
  userId,
  chatId,
  messages,
  needsTools,
  keep,
  defaultOnly = false,
  signal,
}: {
  router: ModelConfigRow;
  userId: string;
  chatId: string;
  messages: readonly UIMessage[];
  needsTools: boolean;
  keep?: MessageRouting | null;
  defaultOnly?: boolean;
  signal?: AbortSignal;
}): Promise<RoutedTurn | null> {
  const config = router.router;
  if (!config) return null;

  const rows = new Map(
    (await listModelConfigs()).map((row) => [row.id, row] as const),
  );
  // A router's own models are not routers: one would route the turn again.
  const target = (id: string) => {
    const row = rows.get(id);
    return row && row.modelType === "chat" && !row.router ? row : null;
  };
  const routed = (
    row: ModelConfigRow,
    rule: MessageRouting["rule"],
    usage: RouterScoringUsage | null = null,
  ): RoutedTurn => ({
    modelConfig: modelConfigForUser(row, userId),
    routing: { modelConfigId: row.id, modelLabel: row.label, rule },
    usage,
  });

  // What a reply says about itself comes from the client in a chat that is
  // not kept, so it is only believed about a model this router answers with.
  const answers = new Set([
    config.defaultModelConfigId,
    ...config.patterns.map((route) => route.modelConfigId),
    ...config.conditions.map((route) => route.modelConfigId),
  ]);
  const kept =
    keep && answers.has(keep.modelConfigId)
      ? target(keep.modelConfigId)
      : null;
  if (keep && kept) return routed(kept, keep.rule);

  const needsImages = messages
    .findLast((message) => message.role === "user")
    ?.parts.some(
      (part) => part.type === "file" && part.mediaType.startsWith("image/"),
    );
  let usage: RouterScoringUsage | null = null;
  const choice = await resolveRoute({
    router: defaultOnly ? { ...config, patterns: [], conditions: [] } : config,
    conversation: routerConversation(messages),
    exists: (id) => target(id) !== null,
    fits: (id) => {
      const row = target(id);
      return Boolean(
        row &&
          (!needsTools || row.toolCallingEnabled !== false) &&
          (!needsImages || takesImages(row)),
      );
    },
    score: async (conditions) => {
      const scorer = config.scoring && target(config.scoring.modelConfigId);
      if (!scorer) return null;
      const result = await scoreConditions({
        modelConfig: modelConfigForUser(scorer, userId),
        conversation: routerConversation(messages),
        conditions,
        chatId,
        signal,
      });
      usage = result.usage;
      return result.scores;
    },
  });
  const row = choice && target(choice.modelConfigId);
  return row ? routed(row, choice.rule, usage) : null;
}
