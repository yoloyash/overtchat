import { isRoutingTier, type RoutingTier } from "@overtchat/shared";
import type { Classification, RoutingFacts } from "./types";

/**
 * The classifier prompt is small on purpose. It answers one question about
 * the request in front of it; it is not a planner, and it never sees the
 * conversation's answer, only the message being answered and a little
 * context around it.
 */
export const ROUTING_INSTRUCTIONS = `You classify one chat request so a router can pick a model.

Tiers:
- easy: greetings, acknowledgements, small talk, single-fact lookups, simple rewrites or formatting. A small model answers these well.
- medium: ordinary coding help, explanations, summarising, everyday questions, one or two steps of reasoning.
- hard: multi-step reasoning, algorithm and architecture design, debugging across several files, proofs, reviews, long structured outputs, or requests that combine several constraints.

Rules:
- Judge the message itself, not the conversation's history.
- If the message continues earlier work ("do it", "and the second one", "why?"), judge the work it continues from the context given.
- Never choose a tier because of who is asking or what the chat did before; only the request matters.

Answer with JSON and nothing else:
{"tier":"easy"|"medium"|"hard","confidence":0..1,"reason":"at most 20 words"}`;

export function buildClassifierPrompt(facts: RoutingFacts): string {
  const lines = [
    facts.previousText
      ? `Earlier message: ${truncate(facts.previousText, 1200)}`
      : "Earlier message: none",
    `Tools available: ${facts.toolsAvailable ? "yes" : "no"}`,
    `Attachments: ${describeAttachments(facts)}`,
    `Continuation of earlier work: ${facts.continuation ? "yes" : "no"}`,
    "",
    `Message: ${truncate(facts.text, 4000)}`,
  ];
  return lines.join("\n");
}

function describeAttachments(facts: RoutingFacts): string {
  const parts: string[] = [];
  if (facts.images > 0) parts.push(`${facts.images} image(s)`);
  if (facts.files > 0) parts.push(`${facts.files} file(s)`);
  return parts.length > 0 ? parts.join(", ") : "none";
}

function truncate(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit)}…`;
}

/**
 * Reads the classifier's answer. A provider that wraps JSON in prose, or that
 * answers with a bare word, is still usable: the first JSON object wins, then
 * a bare tier name, then nothing.
 */
export function parseClassification(raw: string): Classification | null {
  const text = raw.trim();
  if (!text) return null;
  const start = text.indexOf("{");
  const end = text.lastIndexOf("}");
  if (start !== -1 && end > start) {
    try {
      const parsed = JSON.parse(text.slice(start, end + 1)) as unknown;
      const classification = readObject(parsed);
      if (classification) return classification;
    } catch {
      // Fall through to the bare-word read below.
    }
  }
  const word = text.toLowerCase().match(/\b(easy|medium|hard)\b/);
  if (!word) return null;
  return { tier: word[1] as RoutingTier, confidence: 0.4, reason: "Classifier answered without detail." };
}

function readObject(value: unknown): Classification | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  if (!isRoutingTier(record.tier)) return null;
  const confidence =
    typeof record.confidence === "number" && Number.isFinite(record.confidence)
      ? Math.min(1, Math.max(0, record.confidence))
      : 0.5;
  const reason =
    typeof record.reason === "string" && record.reason.trim()
      ? record.reason.trim().slice(0, 200)
      : "Classified by the routing model.";
  return { tier: record.tier, confidence, reason };
}
