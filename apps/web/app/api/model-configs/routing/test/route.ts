import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { routingConfigured, routingMissingParts } from "@overtchat/shared";
import { getServerCapability } from "@/lib/db/serverCapabilities";
import { routeTurn } from "@/lib/chat/routing/route";
import { getRoutingSettings } from "@/lib/chat/routing/settings";

/**
 * Runs one message through the same resolver, prompt, and scoring call the
 * chat path uses, so an administrator can see what Auto would pick before
 * turning it on for real. It spends one small model call and records nothing.
 */
const TestBody = z.object({ text: z.string().trim().min(1).max(4000) });

export async function POST(req: Request) {
  const session = await auth.api.getSession({ headers: req.headers });
  if (!session) return new Response("Unauthorized", { status: 401 });
  if (session.user.role !== "admin") {
    return new Response("Forbidden", { status: 403 });
  }

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: "Expected JSON." }, { status: 400 });
  }
  const parsed = TestBody.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Expected { text }." }, { status: 400 });
  }

  const settings = getRoutingSettings(session.user.id);
  if (!settings.enabled) {
    return Response.json(
      { error: "Auto is not enabled yet. Configure routing settings first." },
      { status: 400 },
    );
  }
  if (!routingConfigured(settings)) {
    return Response.json(
      {
        error: `Auto still needs: ${routingMissingParts(settings).join(", ")}.`,
      },
      { status: 400 },
    );
  }

  const text = parsed.data.text;
  const searchAvailable = getServerCapability("search").provider !== "disabled";
  const result = await routeTurn({
    userId: session.user.id,
    chatId: "tester",
    text,
    previousText: null,
    images: 0,
    files: 0,
    toolsAvailable: searchAvailable,
    historyMessages: 1,
    continuation: false,
    branch: [{ role: "user", content: text }],
    latestUserMessage: { role: "user", content: text },
  });

  if (!result) {
    return Response.json(
      {
        error:
          "Auto could not resolve a usable model: the scoring model or default model is missing, disabled, or not eligible for this message.",
      },
      { status: 400 },
    );
  }

  const { decision, modelConfig, usage } = result;
  return Response.json({
    modelConfigId: decision.modelConfigId,
    modelLabel: modelConfig.label,
    ruleFired: decision.ruleFired,
    score: decision.score,
    matchedRuleId: decision.matchedRuleId,
    reason: decision.reason,
    latencyMs: decision.latencyMs,
    usage: usage
      ? {
          providerId: usage.providerId,
          model: usage.model,
          inputTokens: usage.inputTokens,
          uncachedInputTokens: usage.uncachedInputTokens,
          outputTokens: usage.outputTokens,
          cacheReadTokens: usage.cacheReadTokens,
          cacheWriteTokens: usage.cacheWriteTokens,
          totalTokens: usage.totalTokens,
          finishReason: usage.finishReason,
          inputCostNanoUsd: usage.inputCostNanoUsd,
          outputCostNanoUsd: usage.outputCostNanoUsd,
          cacheReadCostNanoUsd: usage.cacheReadCostNanoUsd,
          cacheWriteCostNanoUsd: usage.cacheWriteCostNanoUsd,
          totalCostNanoUsd: usage.totalCostNanoUsd,
          costSource: usage.costSource,
        }
      : null,
  });
}
