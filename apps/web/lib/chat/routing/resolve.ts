import "server-only";
import vm from "node:vm";
import type { RoutingRule } from "@overtchat/shared";
import type { ModelRouterConfig } from "@overtchat/shared/admin-settings";

/** One message of the conversation as a router reads it. */
export interface RouterMessage {
  role: "user" | "assistant";
  text: string;
}

export interface RouteChoice {
  modelConfigId: string;
  rule: RoutingRule;
}

/**
 * How long one turn's patterns may take to match. An expression that
 * backtracks without end on some message would otherwise hold the whole
 * server, and every reply in progress with it.
 */
export const ROUTER_PATTERNS_TIMEOUT_MS = 250;

const patternContext = vm.createContext(Object.create(null));
const patternScript = new vm.Script(
  "patterns.findIndex((pattern) => pattern !== null && texts.some((text) => pattern.test(text)))",
);

/**
 * The first pattern that matches any message, or -1. Matching runs under a
 * time limit, which a plain `RegExp.test` cannot be given; a turn whose
 * patterns run out of time matches none of them.
 */
function firstMatchingPattern(
  patterns: readonly string[],
  conversation: readonly RouterMessage[],
): number {
  if (patterns.length === 0 || conversation.length === 0) return -1;
  patternContext.patterns = patterns.map((pattern) => {
    try {
      return new RegExp(pattern, "i");
    } catch {
      return null;
    }
  });
  patternContext.texts = conversation.map((message) => message.text);
  try {
    return patternScript.runInContext(patternContext, {
      timeout: ROUTER_PATTERNS_TIMEOUT_MS,
    }) as number;
  } catch (error) {
    console.warn("[model-router] patterns did not finish matching:", error);
    return -1;
  } finally {
    patternContext.patterns = undefined;
    patternContext.texts = undefined;
  }
}

/**
 * Picks the model for a turn.
 *
 * Patterns come first, in order, against every message of the conversation:
 * the first that matches wins and nothing is scored. Otherwise the conditions
 * are scored in one call and the likeliest wins if it reaches the threshold,
 * the one listed higher on a tie. Patterns that take too long match nothing. Anything else goes to the default model,
 * including a turn whose scoring failed.
 *
 * `fits` says whether a model can take this turn as asked, with its images or
 * the tools it needs. A choice that does not fit gives way to the default,
 * then to any other model the router names that does. When none fits the
 * choice stands, and the turn runs as it would for someone who picked that
 * model by hand. Null means the router has no model left to send the turn to.
 */
export async function resolveRoute({
  router,
  conversation,
  exists,
  fits,
  score,
}: {
  router: ModelRouterConfig;
  conversation: readonly RouterMessage[];
  exists: (modelConfigId: string) => boolean;
  fits: (modelConfigId: string) => boolean;
  score: (conditions: string[]) => Promise<number[] | null>;
}): Promise<RouteChoice | null> {
  const fallback: RouteChoice = {
    modelConfigId: router.defaultModelConfigId,
    rule: "default",
  };
  let choice = fallback;

  const pattern =
    router.patterns[
      firstMatchingPattern(
        router.patterns.map((route) => route.pattern),
        conversation,
      )
    ];
  if (pattern) {
    choice = { modelConfigId: pattern.modelConfigId, rule: "pattern" };
  } else if (router.scoring && router.conditions.length > 0) {
    const scores = await score(
      router.conditions.map((route) => route.condition),
    );
    if (scores) {
      let best = 0;
      for (let index = 1; index < scores.length; index += 1) {
        if (scores[index] > scores[best]) best = index;
      }
      if (scores[best] >= router.scoring.threshold) {
        choice = {
          modelConfigId: router.conditions[best].modelConfigId,
          rule: "condition",
        };
      }
    }
  }

  const others = [...router.patterns, ...router.conditions].map(
    (route): RouteChoice => ({
      modelConfigId: route.modelConfigId,
      rule: "default",
    }),
  );
  return (
    [choice, fallback, ...others].find((option) =>
      fits(option.modelConfigId),
    ) ??
    [choice, fallback].find((option) => exists(option.modelConfigId)) ??
    null
  );
}
