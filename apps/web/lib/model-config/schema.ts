import { z } from "zod";
import { ModelHeadersSchema } from "./headers";
import { CustomImageOptionsSchema, customImageOptions } from "./image-options";
import { REASONING_EFFORTS } from "@overtchat/shared";
import { ReasoningOverrideSchema } from "./reasoning-override";
import {
  API_FORMAT_IDS,
  PROVIDERS,
  PROVIDER_IDS,
  type ApiFormat,
  type ProviderId,
} from "@/lib/providers/catalog";

export type { PublicModelConfig } from "@overtchat/shared";

import { MODEL_CREDENTIAL_SCOPES } from "@overtchat/shared/admin-settings";
export type {
  AdminModelConfig,
  ModelPricing,
  CatalogModelPricing,
  ModelCredentialScope,
} from "@overtchat/shared/admin-settings";
export { MODEL_CREDENTIAL_SCOPES };

/**
 * Admin-facing view of one person's credential. A null field means they use
 * the model's own. Administrators see the key, as they do the model's.
 */
export interface AdminModelUserCredential {
  userId: string;
  apiKey: string | null;
  baseUrl: string | null;
  updatedAt: number;
}

const EndpointSchema = z
  .string()
  .trim()
  .min(1, "Endpoint is required")
  .refine(isHttpEndpoint, "Endpoint must be an absolute HTTP or HTTPS URL")
  .transform((value) => value.replace(/\/+$/, ""));

/**
 * Structural model-config validation shared by HTTP routes and the settings UI.
 * Provider-specific semantics are validated by the server registry before save.
 */
const ProviderConnectionObject = z.object({
  providerId: z.enum(PROVIDER_IDS),
  apiFormat: z.enum(API_FORMAT_IDS),
  baseUrl: EndpointSchema,
  apiKey: z
    .string()
    .nullish()
    .transform((value) => value ?? null),
  // Omitted means "unchanged" on a model update, so clients that predate
  // request headers cannot clear them; null removes them.
  headers: ModelHeadersSchema.optional(),
});

export const ProviderConnectionSchema = ProviderConnectionObject.superRefine(
  validateProviderConnection,
);

/** Discovery input; image models can live behind a separate listing. */
export const ModelDiscoverySchema = ProviderConnectionObject.extend({
  modelType: z.enum(["chat", "image"]).optional(),
}).superRefine(validateProviderConnection);

const RuntimeModelFields = {
  model: z.string().trim().min(1, "Model is required"),
  providerOptions: z
    .record(z.string(), z.unknown())
    .nullish()
    .transform((value) => value ?? null),
  toolCallingEnabled: z
    .boolean()
    .nullish()
    .transform((value) => value ?? true),
};

export function supportsLocalReasoningConfig(
  providerId: string,
  apiFormat: string,
): boolean {
  return (
    [
      "vllm",
      "llamacpp",
      "sglang",
      "openrouter",
      "trustedrouter",
      "synthetic",
      "ollamacloud",
    ].includes(providerId) ||
    (providerId === "custom" && apiFormat === "openai-chat")
  );
}

const ModelCapabilitiesSchema = z
  .object({
    maxInputTokens: z.number().int().positive().optional(),
    maxOutputTokens: z.number().int().positive().optional(),
    inputModalities: z.array(z.string().trim().min(1)).optional(),
    outputModalities: z.array(z.string().trim().min(1)).optional(),
    attachment: z.boolean().optional(),
    toolCalling: z.boolean().optional(),
    reasoning: z.boolean().optional(),
    reasoningControls: z
      .object({
        toggle: z.boolean(),
        defaultLevel: z.enum(["off", "on", ...REASONING_EFFORTS]),
        efforts: z.array(z.enum(REASONING_EFFORTS)).optional(),
      })
      .optional(),
    structuredOutput: z.boolean().optional(),
    temperature: z.boolean().optional(),
  })
  .transform((value) => (Object.keys(value).length > 0 ? value : null));

export const ModelPricingSchema = z.object({
  input: z.number().finite().nonnegative(),
  output: z.number().finite().nonnegative(),
  cacheRead: z.number().finite().nonnegative(),
  cacheWrite: z.number().finite().nonnegative(),
});

export const RuntimeModelConfigSchema = ProviderConnectionObject.extend(
  RuntimeModelFields,
).superRefine(validateProviderConnection);

export const ModelConfigSchema = ProviderConnectionObject.extend({
  modelType: z.enum(["chat", "image"]).default("chat"),
  label: z.string().trim().min(1, "Display name is required"),
  ...RuntimeModelFields,
  pricing: ModelPricingSchema.nullish().transform((value) => value ?? null),
  contextWindow: z
    .number()
    .int()
    .positive("Context window must be a positive integer")
    .nullish()
    .transform((value) => value ?? null),
  discoveredContextWindow: z
    .number()
    .int()
    .positive("Detected context window must be a positive integer")
    .nullish()
    .transform((value) => value ?? null),
  discoveredCapabilities: ModelCapabilitiesSchema.nullish().transform(
    (value) => value ?? null,
  ),
  reasoningOverride: ReasoningOverrideSchema.nullish().transform(
    (value) => value ?? null,
  ),
  systemPrompt: z
    .string()
    .nullish()
    .transform((value) => {
      const trimmed = value?.trim();
      return trimmed ? trimmed : null;
    }),
  enabled: z
    .boolean()
    .nullish()
    .transform((value) => value ?? true),
  // Omitted means "unchanged" on update (and `shared` on create), so clients
  // that predate per-user credentials can't silently reset a model's scope.
  credentialScope: z.enum(MODEL_CREDENTIAL_SCOPES).optional(),
  // The image model this chat model's chats create with. Omitted means
  // "unchanged" on update, so a client that predates it cannot clear it;
  // null follows the default image model.
  imageModelId: z.string().trim().min(1).nullable().optional(),
})
  .superRefine((value, context) => {
    // Per-user models take each user's key; the model's own key is optional.
    validateProviderConnection(value, context, {
      apiKeyOptional: value.credentialScope === "user",
    });
    if (value.modelType === "image" && value.credentialScope === "user") {
      context.addIssue({
        code: "custom",
        path: ["credentialScope"],
        message: "Image models use a shared connection.",
      });
    }
    const override = value.reasoningOverride;
    if (
      override &&
      !supportsLocalReasoningConfig(value.providerId, value.apiFormat)
    ) {
      context.addIssue({
        code: "custom",
        path: ["reasoningOverride"],
        message:
          "Custom thinking levels require a local or Chat Completions provider.",
      });
    }
    if (value.modelType === "image") {
      if (
        !["openai", "google", "openrouter", "custom"].includes(value.providerId)
      ) {
        context.addIssue({
          code: "custom",
          path: ["providerId"],
          message:
            "Image models support OpenAI, Google Gemini, OpenRouter, and custom OpenAI-compatible providers.",
        });
      }
      if (value.providerId === "custom") {
        if (value.apiFormat !== "openai-images")
          context.addIssue({
            code: "custom",
            path: ["apiFormat"],
            message:
              "Custom image models require the OpenAI Images API format.",
          });
        const options = CustomImageOptionsSchema.safeParse(
          value.providerOptions ?? {},
        );
        if (!options.success)
          for (const issue of options.error.issues)
            context.addIssue({
              ...issue,
              path: ["providerOptions", ...issue.path],
            });
      }
      if (!isHttpEndpoint(value.baseUrl)) return;
      const endpoint = new URL(value.baseUrl);
      if (
        endpoint.username ||
        endpoint.password ||
        endpoint.search ||
        endpoint.hash
      ) {
        context.addIssue({
          code: "custom",
          path: ["baseUrl"],
          message:
            "Use an endpoint without credentials, query parameters, or fragments.",
        });
      }
    } else if (value.apiFormat === "openai-images") {
      context.addIssue({
        code: "custom",
        path: ["apiFormat"],
        message: "The Images API cannot be used for chat.",
      });
    }
  })
  .transform((value) =>
    value.modelType === "image"
      ? {
          ...value,
          toolCallingEnabled: false,
          imageModelId: null,
          systemPrompt: null,
          providerOptions:
            value.providerId === "custom"
              ? customImageOptions(value.providerOptions)
              : null,
          contextWindow: null,
          discoveredContextWindow: null,
          discoveredCapabilities: null,
          reasoningOverride: null,
          // Image usage carries no cache tokens, so only input and output
          // rates apply. OpenRouter reports each image's charge, so it takes
          // no rates; custom backends are priced from the usage they report.
          pricing:
            value.pricing && value.providerId !== "openrouter"
              ? { ...value.pricing, cacheRead: 0, cacheWrite: 0 }
              : null,
        }
      : value,
  );

export type ModelConfigInput = z.infer<typeof ModelConfigSchema>;

/** How many models one bulk add may carry. */
export const MAX_MODELS_PER_ADD = 100;

/**
 * Several chat models added together. Image models are added one at a time.
 */
export const ModelConfigsSchema = z.object({
  modelConfigs: z
    .array(ModelConfigSchema)
    .min(1, "Choose at least one model")
    .max(
      MAX_MODELS_PER_ADD,
      `Add up to ${MAX_MODELS_PER_ADD} models at a time`,
    )
    .refine(
      (models) => models.every((model) => model.modelType === "chat"),
      "Only chat models can be added together",
    ),
});

/**
 * The connection to validate a model config with before save. A per-user model
 * may have no key of its own (each person brings one), so a placeholder stands
 * in for providers that require one; it is never stored or sent.
 */
export function connectionForValidation(input: ModelConfigInput): ModelConfigInput {
  return input.credentialScope === "user" && !input.apiKey
    ? { ...input, apiKey: "per-user-credential" }
    : input;
}

/**
 * An administrator's write of one person's credential for a per-user model.
 * An omitted `apiKey` keeps the stored one; `null` or "" removes it, so the
 * person uses the model's own key again.
 */
export const ModelUserCredentialSchema = z.object({
  apiKey: z
    .string()
    .trim()
    .nullish()
    .transform((value) => (value === undefined ? undefined : value || null)),
  baseUrl: EndpointSchema.nullish().transform((value) => value ?? null),
});

export type ModelUserCredentialInput = z.infer<typeof ModelUserCredentialSchema>;
/** The request body clients send (omit `apiKey` to keep the stored key). */
export type ModelUserCredentialWrite = z.input<typeof ModelUserCredentialSchema>;

export interface ModelDiscoveryInput {
  providerId: ProviderId;
  apiFormat: ApiFormat;
  baseUrl: string;
  apiKey?: string | null;
  headers?: Record<string, string> | null;
  modelType?: "chat" | "image";
}

function validateProviderConnection(
  value: z.infer<typeof ProviderConnectionObject>,
  context: z.RefinementCtx,
  { apiKeyOptional = false }: { apiKeyOptional?: boolean } = {},
) {
  const provider = PROVIDERS[value.providerId];
  if (provider.requiresApiKey && !value.apiKey && !apiKeyOptional) {
    context.addIssue({
      code: "custom",
      path: ["apiKey"],
      message: `${provider.label} requires an API key`,
    });
  }
  if (value.providerId === "custom" && value.apiFormat === "auto") {
    context.addIssue({
      code: "custom",
      path: ["apiFormat"],
      message: "Custom providers require an explicit API format",
    });
  }
  if (value.providerId !== "custom" && value.apiFormat !== "auto") {
    context.addIssue({
      code: "custom",
      path: ["apiFormat"],
      message: `${provider.label} manages its API format automatically`,
    });
  }
}

function isHttpEndpoint(value: string): boolean {
  try {
    const endpoint = new URL(value);
    return endpoint.protocol === "http:" || endpoint.protocol === "https:";
  } catch {
    return false;
  }
}
