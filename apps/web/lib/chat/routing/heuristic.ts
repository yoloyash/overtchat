import type { RoutingTier } from "@overtchat/shared";
import type { Classification, RoutingFacts } from "./types";

/**
 * The tier a request falls into when no model answer arrives in time.
 *
 * The heuristic only decides *upward* detail: a long multi-part message, code,
 * or an explicit "prove/derive/compare" ask is treated as hard, and a short
 * social message as easy. Everything else is medium, which is the safe middle
 * when the classifier is unavailable.
 */
const HARD_MARKERS = [
  "step by step",
  "step-by-step",
  "prove",
  "derive",
  "design",
  "architecture",
  "refactor",
  "migrate",
  "debug",
  "root cause",
  "compare",
  "trade-off",
  "tradeoff",
  "analyze",
  "analyse",
  "implement",
  "optimi",
  "review",
];

const CODE_MARKERS = ["```", "function ", "def ", "class ", "SELECT ", "import "];

const EASY_MARKERS = [
  "hi",
  "hello",
  "hey",
  "thanks",
  "thank you",
  "good morning",
  "good night",
  "what's up",
  "whats up",
];

function wordCount(text: string): number {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

function hasMarker(text: string, markers: readonly string[]): boolean {
  return markers.some((marker) => text.includes(marker));
}

export function heuristicClassification(
  facts: RoutingFacts,
): Classification {
  const text = facts.text.toLowerCase();
  const words = wordCount(facts.text);

  if (hasMarker(text, HARD_MARKERS) || hasMarker(facts.text, CODE_MARKERS) || words >= 220) {
    return {
      tier: "hard",
      confidence: 0.5,
      reason: "Long or multi-step request; the classifier was unavailable.",
    };
  }

  if (
    words <= 6 &&
    !facts.continuation &&
    !facts.toolsAvailable &&
    facts.files === 0 &&
    hasMarker(text, EASY_MARKERS)
  ) {
    return {
      tier: "easy",
      confidence: 0.5,
      reason: "Short social message; the classifier was unavailable.",
    };
  }

  return {
    tier: "medium",
    confidence: 0.4,
    reason: "No clear signal; medium is the safe default.",
  };
}

/**
 * The router never takes more than one step from the previous turn's tier
 * unless it is confident. A single misread must not move a conversation from
 * its cheap model straight to its most expensive one.
 */
export function stabilizeTier(
  tier: RoutingTier,
  previousTier: RoutingTier | null,
  confidence: number,
): { tier: RoutingTier; stepped: boolean } {
  if (!previousTier || previousTier === tier) return { tier, stepped: false };
  const distance = Math.abs(
    ["easy", "medium", "hard"].indexOf(tier) -
      ["easy", "medium", "hard"].indexOf(previousTier),
  );
  if (distance <= 1 || confidence >= 0.75) return { tier, stepped: false };
  const index = ["easy", "medium", "hard"].indexOf(previousTier);
  const direction = tier === "hard" ? 1 : -1;
  const steppedTier = ["easy", "medium", "hard"][index + direction] as RoutingTier;
  return { tier: steppedTier, stepped: true };
}
