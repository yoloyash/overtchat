"use client";

import {
  resolveChatModelId,
  REASONING_EFFORTS,
  type ModelCapabilities,
  type ModelReasoningLevel,
  type ReasoningEffort,
} from "@overtchat/shared";
import { useState } from "react";
import { useModelPreferences } from "@/lib/queries/modelPreferences";
import { useOptionalProject } from "@/lib/queries/projects";
import type {
  CatalogModelPricing,
  ModelDiscoveryInput,
} from "@/lib/model-config/schema";
import type {
  ReasoningOverride,
  ThinkingCheckResult,
} from "@/lib/model-config/reasoning-override";
import { apiUrl } from "@/lib/api-url";

export interface AvailableModel {
  id: string;
  /** Limit reported by the provider endpoint. */
  contextWindow?: number;
  /** Exact vendored-catalog fallback for UI guidance. */
  catalogContextWindow?: number;
  /** Capabilities explicitly reported by the configured endpoint. */
  capabilities?: ModelCapabilities;
  /** Exact vendored-catalog fallback for UI guidance. */
  catalogCapabilities?: ModelCapabilities;
  /** Exact vendored-catalog base rates for UI guidance. */
  catalogPricing?: CatalogModelPricing;
}

export function useSelectedModel(
  models: readonly { id: string }[] | null,
  initialModelId?: string | null,
  projectId?: string | null,
): [string, (id: string) => void] {
  const preferences = useModelPreferences();
  const project = useOptionalProject(projectId);
  const [selection, setSelection] = useState<string | null>(
    initialModelId ?? null,
  );
  // Wait for this mount's default refresh before initializing a new chat.
  const waiting =
    !models?.some((model) => model.id === selection) &&
    (preferences.isPending ||
      preferences.isFetching ||
      (Boolean(projectId) && project.isPending));
  const selectedId = waiting
    ? ""
    : resolveChatModelId(
        models ?? [],
        selection,
        project.data?.defaultModelId,
        preferences.data?.defaultModelId,
      );
  if (selectedId && selectedId !== selection) setSelection(selectedId);
  return [selectedId, setSelection];
}

export interface ModelDiscoveryResult {
  models: AvailableModel[];
  /** The endpoint the server found the models at, when not the one sent. */
  baseUrl?: string;
}

export async function fetchModelsForProvider(
  input: ModelDiscoveryInput,
): Promise<ModelDiscoveryResult> {
  const res = await fetch(apiUrl("/api/models"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const json = (await res.json()) as {
    models?: unknown;
    baseUrl?: unknown;
    error?: string;
  };
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return {
    models: readAvailableModels(json.models),
    ...(typeof json.baseUrl === "string" && json.baseUrl
      ? { baseUrl: json.baseUrl }
      : {}),
  };
}

function readAvailableModels(models: unknown): AvailableModel[] {
  if (!Array.isArray(models)) return [];
  return models.flatMap((value): AvailableModel[] => {
    if (!value || typeof value !== "object" || Array.isArray(value)) return [];
    const record = value as Record<string, unknown>;
    if (typeof record.id !== "string" || !record.id) return [];
    const contextWindow =
      typeof record.contextWindow === "number" &&
      Number.isInteger(record.contextWindow) &&
      record.contextWindow > 0
        ? record.contextWindow
        : undefined;
    const catalogContextWindow =
      typeof record.catalogContextWindow === "number" &&
      Number.isInteger(record.catalogContextWindow) &&
      record.catalogContextWindow > 0
        ? record.catalogContextWindow
        : undefined;
    const capabilities = readCapabilities(record.capabilities);
    const catalogCapabilities = readCapabilities(record.catalogCapabilities);
    const catalogPricing = readCatalogPricing(record.catalogPricing);
    return [
      {
        id: record.id,
        ...(contextWindow === undefined ? {} : { contextWindow }),
        ...(catalogContextWindow === undefined ? {} : { catalogContextWindow }),
        ...(capabilities === undefined ? {} : { capabilities }),
        ...(catalogCapabilities === undefined ? {} : { catalogCapabilities }),
        ...(catalogPricing === undefined ? {} : { catalogPricing }),
      },
    ];
  });
}

function readCatalogPricing(value: unknown): CatalogModelPricing | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const pricingKeys = ["input", "output", "cacheRead", "cacheWrite"] as const;
  if (
    typeof record.tiered !== "boolean" ||
    pricingKeys.some(
      (key) =>
        typeof record[key] !== "number" ||
        !Number.isFinite(record[key]) ||
        (record[key] as number) < 0,
    )
  ) {
    return undefined;
  }
  return {
    input: record.input as number,
    output: record.output as number,
    cacheRead: record.cacheRead as number,
    cacheWrite: record.cacheWrite as number,
    tiered: record.tiered,
  };
}

function readCapabilities(value: unknown): ModelCapabilities | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  const result: ModelCapabilities = {};
  for (const key of ["maxInputTokens", "maxOutputTokens"] as const) {
    const candidate = record[key];
    if (
      typeof candidate === "number" &&
      Number.isSafeInteger(candidate) &&
      candidate > 0
    ) {
      result[key] = candidate;
    }
  }
  for (const key of ["inputModalities", "outputModalities"] as const) {
    const candidate = record[key];
    if (!Array.isArray(candidate)) continue;
    const values = candidate.flatMap((item) =>
      typeof item === "string" && item.trim() ? [item.trim()] : [],
    );
    if (values.length > 0) result[key] = [...new Set(values)];
  }
  for (const key of [
    "attachment",
    "toolCalling",
    "reasoning",
    "structuredOutput",
    "temperature",
  ] as const) {
    const candidate = record[key];
    if (typeof candidate === "boolean") result[key] = candidate;
  }
  const reasoningControls = readReasoningControls(record.reasoningControls);
  if (reasoningControls) result.reasoningControls = reasoningControls;
  return Object.keys(result).length > 0 ? result : undefined;
}

function readReasoningControls(
  value: unknown,
): ModelCapabilities["reasoningControls"] | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return undefined;
  }
  const record = value as Record<string, unknown>;
  if (typeof record.toggle !== "boolean") return undefined;
  const defaultLevel = readReasoningLevel(record.defaultLevel);
  if (!defaultLevel) return undefined;
  const efforts = Array.isArray(record.efforts)
    ? record.efforts.filter((effort): effort is ReasoningEffort =>
        REASONING_EFFORTS.includes(effort as ReasoningEffort),
      )
    : undefined;
  return {
    toggle: record.toggle,
    defaultLevel,
    ...(efforts && efforts.length > 0
      ? { efforts: [...new Set(efforts)] }
      : {}),
  };
}

function readReasoningLevel(value: unknown): ModelReasoningLevel | undefined {
  if (value === "off" || value === "on") return value;
  return REASONING_EFFORTS.includes(value as ReasoningEffort)
    ? (value as ReasoningEffort)
    : undefined;
}

export async function checkThinkingLevels(
  input: ModelDiscoveryInput & {
    model: string;
    reasoningOverride: ReasoningOverride;
  },
): Promise<ThinkingCheckResult> {
  const res = await fetch(apiUrl("/api/models/thinking-check"), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  const json = (await res.json()) as ThinkingCheckResult & { error?: string };
  if (!res.ok) throw new Error(json.error ?? `HTTP ${res.status}`);
  return json;
}
