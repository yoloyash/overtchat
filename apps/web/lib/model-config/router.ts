import { z } from "zod";
import {
  DEFAULT_MODEL_ROUTER_THRESHOLD,
  type ModelRouterConfig,
} from "@overtchat/shared/admin-settings";

export type {
  ModelRouterConfig,
  ModelRouterInput,
} from "@overtchat/shared/admin-settings";

export const MAX_ROUTER_PATTERNS = 50;
export const MAX_ROUTER_CONDITIONS = 20;

export function isValidRouterPattern(pattern: string): boolean {
  try {
    new RegExp(pattern, "i");
    return true;
  } catch {
    return false;
  }
}

/** The models a router names, each once. */
export function routerModelIds(router: ModelRouterConfig): string[] {
  return [
    ...new Set([
      ...router.patterns.map((route) => route.modelConfigId),
      ...router.conditions.map((route) => route.modelConfigId),
      router.defaultModelConfigId,
      ...(router.scoring ? [router.scoring.modelConfigId] : []),
    ]),
  ];
}

const ModelId = z.string().trim().min(1, "Choose a model");

/**
 * The shape of a router an administrator saves. Whether the models it names
 * exist and can be routed to is checked against the database on save.
 */
export const ModelRouterInputSchema = z
  .object({
    label: z.string().trim().min(1, "Display name is required"),
    enabled: z
      .boolean()
      .nullish()
      .transform((value) => value ?? true),
    router: z.object({
      patterns: z
        .array(
          z.object({
            pattern: z
              .string()
              .min(1, "A pattern cannot be empty")
              .max(500, "A pattern can be at most 500 characters")
              .refine(isValidRouterPattern, "Invalid pattern"),
            modelConfigId: ModelId,
          }),
        )
        .max(MAX_ROUTER_PATTERNS)
        .default([]),
      conditions: z
        .array(
          z.object({
            condition: z
              .string()
              .trim()
              .min(1, "A condition cannot be empty")
              .max(1000, "A condition can be at most 1000 characters"),
            modelConfigId: ModelId,
          }),
        )
        .max(MAX_ROUTER_CONDITIONS)
        .default([]),
      defaultModelConfigId: ModelId,
      scoring: z
        .object({
          modelConfigId: ModelId,
          threshold: z
            .number()
            .min(0, "The threshold must be between 0 and 1")
            .max(1, "The threshold must be between 0 and 1")
            .default(DEFAULT_MODEL_ROUTER_THRESHOLD),
        })
        .nullish()
        .transform((value) => value ?? null),
    }),
  })
  .superRefine((value, context) => {
    if (value.router.conditions.length > 0 && !value.router.scoring) {
      context.addIssue({
        code: "custom",
        path: ["router", "scoring"],
        message: "Conditions need a scoring model",
      });
    }
  })
  .transform((value) => ({
    ...value,
    // Nothing to score without conditions, so nothing to keep either.
    router: {
      ...value.router,
      scoring: value.router.conditions.length > 0 ? value.router.scoring : null,
    },
  }));
