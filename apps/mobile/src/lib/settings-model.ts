import type { TFunction } from "i18next";
import { i18n } from "@overtchat/shared/i18n";
import type { AdminModelConfig } from "@overtchat/shared/admin-settings";
import { reasoningOverrideIssue } from "./reasoning";
import {
  EXPLICIT_API_FORMAT_IDS,
  findProvider,
  isProviderId,
  providerDisplayLabel,
  PROVIDERS,
  PROVIDER_IDS,
  type ApiFormat,
  type ExplicitApiFormat,
  type ProviderId,
} from "@overtchat/shared/provider-catalog";
/** A newer server can send provider IDs this build does not know. */
export type SettingsModelConfig = Omit<AdminModelConfig, "providerId"> & {
  providerId: string;
};
export type ModelDraft = Pick<
  SettingsModelConfig,
  | "modelType"
  | "label"
  | "providerId"
  | "apiFormat"
  | "baseUrl"
  | "apiKey"
  | "model"
  | "pricing"
  | "contextWindow"
  | "discoveredContextWindow"
  | "discoveredCapabilities"
  | "reasoningOverride"
  | "systemPrompt"
  | "providerOptions"
  | "toolCallingEnabled"
  | "enabled"
  // Left out of a save when the server did not send it, which keeps its value.
  | "imageModelId"
>;
export function modelDraft(model?: SettingsModelConfig): ModelDraft {
  if (!model)
    return {
      modelType: "chat",
      label: "",
      providerId: "openai",
      apiFormat: "auto",
      baseUrl: PROVIDERS.openai.defaultBaseUrl,
      apiKey: null,
      model: "",
      pricing: null,
      contextWindow: null,
      discoveredContextWindow: null,
      discoveredCapabilities: null,
      reasoningOverride: null,
      systemPrompt: null,
      providerOptions: null,
      toolCallingEnabled: true,
      enabled: true,
    };
  const {
    modelType,
    label,
    providerId,
    apiFormat,
    baseUrl,
    apiKey,
    model: name,
    pricing,
    contextWindow,
    discoveredContextWindow,
    discoveredCapabilities,
    reasoningOverride,
    systemPrompt,
    providerOptions,
    toolCallingEnabled,
    enabled,
    imageModelId,
  } = model;
  return {
    modelType,
    label,
    providerId,
    apiFormat,
    baseUrl,
    apiKey,
    model: name,
    pricing,
    contextWindow,
    discoveredContextWindow,
    discoveredCapabilities,
    reasoningOverride,
    systemPrompt,
    providerOptions,
    toolCallingEnabled,
    enabled,
    imageModelId,
  };
}
export function providerLabel(
  model: Pick<SettingsModelConfig, "providerId" | "displayProvider">,
  t: TFunction,
): string {
  return isProviderId(model.providerId)
    ? providerDisplayLabel(model.providerId, t)
    : (model.displayProvider ?? model.providerId);
}
/** Providers the server accepts for each model type. */
export function modelProviders(modelType: ModelDraft["modelType"]) {
  return modelType === "image"
    ? ([
        "openai",
        "google",
        "openrouter",
        "custom",
      ] as const satisfies ProviderId[])
    : PROVIDER_IDS;
}

/** API formats a custom provider can use for each model type. */
export function customApiFormats(
  modelType: ModelDraft["modelType"],
): ExplicitApiFormat[] {
  return modelType === "image"
    ? ["openai-images"]
    : EXPLICIT_API_FORMAT_IDS.filter((id) => id !== "openai-images");
}

function defaultApiFormat(
  providerId: ProviderId,
  modelType: ModelDraft["modelType"],
): ApiFormat {
  return providerId === "custom"
    ? customApiFormats(modelType)[0]
    : PROVIDERS[providerId].defaultApiFormat;
}

export function changeModelType(
  draft: ModelDraft,
  modelType: ModelDraft["modelType"],
): ModelDraft {
  if (!(modelProviders(modelType) as readonly string[]).includes(draft.providerId))
    return changeModelProvider({ ...draft, modelType }, "openai");
  return {
    ...draft,
    modelType,
    apiFormat:
      draft.providerId === "custom" &&
      !customApiFormats(modelType).includes(draft.apiFormat as ExplicitApiFormat)
        ? customApiFormats(modelType)[0]
        : draft.apiFormat,
  };
}

export function changeModelProvider(
  draft: ModelDraft,
  providerId: ProviderId,
): ModelDraft {
  return {
    ...draft,
    providerId,
    apiFormat: defaultApiFormat(providerId, draft.modelType),
    baseUrl: PROVIDERS[providerId].defaultBaseUrl,
    apiKey: null,
    model: "",
    providerOptions: null,
    discoveredContextWindow: null,
    discoveredCapabilities: null,
    reasoningOverride: null,
  };
}
export function parseModelDraft(
  draft: ModelDraft,
  options: string,
  context: string,
): ModelDraft {
  if (!draft.label.trim() || !draft.model.trim())
    throw new Error(i18n.t("models.mobile.validation.nameAndModelRequired"));
  const url = new URL(draft.baseUrl.trim());
  if (!["http:", "https:"].includes(url.protocol))
    throw new Error(i18n.t("models.mobile.validation.invalidEndpoint"));
  // The server validates providers this build does not know.
  if (findProvider(draft.providerId)?.requiresApiKey && !draft.apiKey?.trim())
    throw new Error(i18n.t("models.mobile.validation.apiKeyRequired"));
  let providerOptions: Record<string, unknown> | null = null;
  if (options.trim()) {
    const parsed = JSON.parse(options);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed))
      throw new Error(i18n.t("models.mobile.validation.providerOptionsObject"));
    providerOptions = parsed;
  }
  const contextWindow = context.trim() ? Number(context) : null;
  if (
    contextWindow !== null &&
    (!Number.isSafeInteger(contextWindow) || contextWindow < 1)
  )
    throw new Error(i18n.t("models.mobile.validation.invalidContextWindow"));
  if (
    draft.pricing &&
    Object.values(draft.pricing).some((v) => !Number.isFinite(v) || v < 0)
  )
    throw new Error(i18n.t("models.mobile.validation.invalidPricing"));
  if (draft.reasoningOverride) {
    const issue = reasoningOverrideIssue(draft.reasoningOverride, i18n.t);
    if (issue) throw new Error(issue);
  }
  return {
    ...draft,
    label: draft.label.trim(),
    model: draft.model.trim(),
    baseUrl: draft.baseUrl.trim(),
    apiKey: draft.apiKey?.trim() || null,
    providerOptions,
    contextWindow,
  };
}
