import type { LanguageModelMiddleware } from "ai";
import type { SharedV4ProviderOptions as ProviderOptions } from "@ai-sdk/provider";

const outputKeys = [
  "max_tokens",
  "max_completion_tokens",
  "max_output_tokens",
  "maxTokens",
  "maxCompletionTokens",
  "maxOutputTokens",
];

/** Read explicit output allowances without mutating the request. If aliases
 * coexist, reserve the largest: precedence differs between compatible servers. */
export function configuredOutputTokens(
  options: ProviderOptions | undefined,
): number | undefined {
  const limits = Object.values(options ?? {}).flatMap((values) =>
    outputKeys.flatMap((key) => {
      const value = values[key];
      return typeof value === "number" && Number.isFinite(value) && value > 0
        ? [Math.ceil(value)]
        : [];
    }),
  );
  return limits.length ? Math.max(...limits) : undefined;
}

/** Bound summary requests only. Ordinary replies keep their original options. */
export function withSummaryOutputBudget(
  options: ProviderOptions | undefined,
  maxOutputTokens: number,
): ProviderOptions | undefined {
  if (!options) return options;
  return Object.fromEntries(
    Object.entries(options).map(([provider, values]) => [
      provider,
      Object.fromEntries(
        Object.entries(values).map(([key, value]) => [
          key,
          outputKeys.includes(key)
            ? typeof value === "number" && Number.isFinite(value) && value > 0
              ? Math.min(value, maxOutputTokens)
              : maxOutputTokens
            : value,
        ]),
      ),
    ]),
  );
}

/**
 * The Messages API requires `max_tokens`, and the SDK fills a missing one from
 * its own model list: 4096 for any ID it does not know. Send the configured
 * allowance, else the model's own limit. A limit the caller sets stays as is.
 */
export function requiredOutputLimitMiddleware(
  modelMaxOutputTokens: number | undefined,
): LanguageModelMiddleware {
  return {
    specificationVersion: "v4",
    transformParams: async ({ params }) => {
      if (params.maxOutputTokens != null) return params;
      const limit =
        configuredOutputTokens(params.providerOptions) ?? modelMaxOutputTokens;
      if (!limit) return params;
      // The SDK adds a fixed thinking budget on top of this value; the limit
      // here is the whole reply, as `max_tokens` is for the provider.
      return {
        ...params,
        maxOutputTokens: Math.max(
          1,
          limit - fixedThinkingBudget(params.providerOptions),
        ),
      };
    },
  };
}

function fixedThinkingBudget(options: ProviderOptions | undefined): number {
  for (const values of Object.values(options ?? {})) {
    const thinking = values.thinking;
    if (
      thinking &&
      typeof thinking === "object" &&
      !Array.isArray(thinking) &&
      thinking.type === "enabled"
    ) {
      const budget = thinking.budgetTokens;
      // 1024 is what the SDK sends when thinking is on without a budget.
      return typeof budget === "number" && budget > 0 ? budget : 1024;
    }
  }
  return 0;
}
