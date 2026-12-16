import { z } from "zod";
import { auth } from "@/lib/auth/server";
import { routingConfigured } from "@overtchat/shared";
import {
  getModelConfig,
  listModelConfigs,
  modelConfigForUser,
} from "@/lib/db/modelConfigs";
import { classifyTurn } from "@/lib/chat/routing/classify";
import { resolveTierModel } from "@/lib/chat/routing/eligibility";
import { estimateInputTokens } from "@/lib/chat/routing/route";
import { getRoutingSettings } from "@/lib/chat/routing/settings";

/**
 * Runs one message through the decision model exactly as a turn would, so an
 * administrator can see what Auto would pick before turning it on for real.
 * It spends one small model call and records nothing.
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
  if (!settings.enabled || !routingConfigured(settings) || !settings.decisionModelConfigId) {
    return Response.json(
      { error: "Auto is not configured yet. Pick a decision model and a fast tier." },
      { status: 400 },
    );
  }
  const row = await getModelConfig(settings.decisionModelConfigId);
  if (!row) {
    return Response.json({ error: "The decision model is missing." }, { status: 400 });
  }
  const config = modelConfigForUser(row, session.user.id);
  const result = await classifyTurn({
    config,
    facts: {
      text: parsed.data.text,
      previousText: null,
      images: 0,
      files: 0,
      toolsAvailable: false,
      continuation: false,
      historyMessages: 0,
      estimatedInputTokens: estimateInputTokens({
        text: parsed.data.text,
        previousText: null,
        images: 0,
      }),
    },
    timeoutMs: settings.decisionTimeoutMs,
  });

  const classification = result.classification;
  if (!classification) {
    return Response.json({
      error: result.error ?? "The decision model did not answer with a tier.",
      latencyMs: result.latencyMs,
    });
  }

  const needs = {
    tools: false,
    vision: false,
    estimatedInputTokens: estimateInputTokens({
      text: parsed.data.text,
      previousText: null,
      images: 0,
    }),
  };
  const models = new Map(
    (await listModelConfigs()).map(
      (row) => [row.id, modelConfigForUser(row, session.user.id)] as const,
    ),
  );
  const chosen = resolveTierModel(
    settings,
    classification.tier,
    models,
    needs,
    session.user.id,
  );
  return Response.json({
    tier: classification.tier,
    confidence: classification.confidence,
    reason: classification.reason,
    latencyMs: result.latencyMs,
    modelConfigId: chosen?.modelConfigId ?? null,
    fallbackFrom:
      chosen && chosen.requestedModelConfigId !== chosen.modelConfigId
        ? chosen.requestedModelConfigId
        : null,
  });
}
