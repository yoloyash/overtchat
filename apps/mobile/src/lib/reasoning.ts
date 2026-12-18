import type { TFunction } from "i18next";
import {
  REASONING_EFFORTS,
  type ModelReasoningControls,
  type ModelReasoningLevel,
} from "@overtchat/shared";
import type {
  ReasoningOverride,
  ReasoningRequestFields,
} from "@overtchat/shared/admin-settings";

export const MODEL_REASONING_LEVELS = [
  "on",
  "off",
  ...REASONING_EFFORTS,
] as const satisfies readonly ModelReasoningLevel[];

/** Providers whose thinking levels are administrator-declared request fields. */
export function supportsReasoningOverride(
  providerId: string,
  apiFormat: string,
): boolean {
  return (
    ["vllm", "llamacpp", "sglang", "openrouter"].includes(providerId) ||
    (providerId === "custom" && apiFormat === "openai-chat")
  );
}

export function reasoningOptionsForControls(
  controls: ModelReasoningControls | undefined,
): ModelReasoningLevel[] {
  if (!controls) return [];
  const options: ModelReasoningLevel[] = [];
  if (controls.efforts?.length) {
    if (controls.toggle) options.push("off");
    if (controls.defaultLevel === "on") options.push("on");
    options.push(...controls.efforts);
  } else if (controls.toggle) {
    options.push("on", "off");
  }
  return [...new Set(options)];
}

/** Configured levels in display order, even when no default is set yet. */
export function reasoningLevelsFromOverride(
  override: ReasoningOverride,
): ModelReasoningLevel[] {
  return MODEL_REASONING_LEVELS.filter((level) => level in override.requests);
}

/** Public controls for a valid override; undefined hides the selector. */
export function reasoningControlsFromOverride(
  override: ReasoningOverride,
): ModelReasoningControls | undefined {
  const { defaultLevel, requests } = override;
  const efforts = REASONING_EFFORTS.filter((effort) => effort in requests);
  if (!defaultLevel || (efforts.length === 0 && !("off" in requests))) {
    return undefined;
  }
  return {
    toggle: "off" in requests,
    defaultLevel,
    ...(efforts.length > 0 ? { efforts } : {}),
  };
}

/** Fields sent for models without an override, kept for saved detections. */
export function legacyReasoningFields(
  level: ModelReasoningLevel,
): ReasoningRequestFields {
  return {
    reasoning_effort:
      level === "off" ? "none" : level === "on" ? null : level,
    chat_template_kwargs: { enable_thinking: level !== "off" },
  };
}

/** An override that sends exactly what the catalog or detected controls send. */
export function overrideFromControls(
  controls: ModelReasoningControls,
): ReasoningOverride {
  const levels: ModelReasoningLevel[] = controls.efforts?.length
    ? [
        ...(controls.toggle ? (["off"] as const) : []),
        ...(controls.defaultLevel === "on" ? (["on"] as const) : []),
        ...controls.efforts,
      ]
    : controls.toggle
      ? ["on", "off"]
      : [];
  return {
    defaultLevel: controls.defaultLevel,
    requests: Object.fromEntries(
      levels.map((level) => [level, legacyReasoningFields(level)]),
    ),
  };
}

/** Update the default without replacing administrator-configured fields. */
export function withDefaultReasoningLevel(
  override: ReasoningOverride,
  level: ModelReasoningLevel,
): ReasoningOverride {
  if (!(level in override.requests)) return override;
  return { ...override, defaultLevel: level };
}

export function reasoningOverrideIssue(
  value: {
    defaultLevel?: string;
    requests: Record<string, unknown>;
  },
  t: TFunction,
): string | undefined {
  const levels = Object.keys(value.requests);
  const unknown = levels.find(
    (level) => !(MODEL_REASONING_LEVELS as readonly string[]).includes(level),
  );
  if (unknown !== undefined) {
    return t("models.thinking.unknownLevel", {
      level: unknown,
      levels: MODEL_REASONING_LEVELS.join(", "),
    });
  }
  if (levels.length === 0) return undefined;
  const hasEfforts = levels.some((level) =>
    (REASONING_EFFORTS as readonly string[]).includes(level),
  );
  if (!hasEfforts && !(levels.includes("on") && levels.includes("off"))) {
    return t("models.thinking.missingOnOffOrEffort");
  }
  if (!value.defaultLevel) {
    return t("models.thinking.missingDefaultLevel");
  }
  if (!levels.includes(value.defaultLevel)) {
    return t("models.thinking.defaultLevelNotConfigured");
  }
  if (hasEfforts && levels.includes("on") && value.defaultLevel !== "on") {
    return t("models.thinking.onOnlyDefaultWithEfforts");
  }
  return undefined;
}
