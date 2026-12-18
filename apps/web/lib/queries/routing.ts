"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { RoutingSettings } from "@overtchat/shared";
import { apiUrl } from "@/lib/api-url";
import { modelConfigKeys } from "@/lib/queries/keys";

export interface RoutingSettingsView {
  settings: RoutingSettings;
  configured: boolean;
  missingParts: string[];
  epoch: number;
}

/**
 * The current user's Auto settings. A failed read means routing is not set up,
 * which is exactly what the model picker needs to know, so errors are quiet
 * and the shape stays the same.
 */
export function useRoutingSettings(enabled = true) {
  return useQuery({
    queryKey: modelConfigKeys.routing(),
    enabled,
    staleTime: 60 * 1000,
    queryFn: async (): Promise<RoutingSettingsView | null> => {
      const r = await fetch(apiUrl("/api/model-configs/routing"));
      if (!r.ok) return null;
      return (await r.json()) as RoutingSettingsView;
    },
  });
}

export function useSetRoutingSettings() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (settings: RoutingSettings): Promise<RoutingSettingsView> => {
      const r = await fetch(apiUrl("/api/model-configs/routing"), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings }),
      });
      const json = (await r.json()) as RoutingSettingsView & {
        error?: string;
        errors?: Record<string, string>;
      };
      if (!r.ok) {
        throw new Error(json.error ?? `HTTP ${r.status}`);
      }
      return json;
    },
    onSuccess: (view) => {
      queryClient.setQueryData(modelConfigKeys.routing(), view);
    },
  });
}

export interface RoutingTestResult {
  modelConfigId: string;
  modelLabel?: string | null;
  ruleFired: "pattern" | "condition" | "default";
  score: number | null;
  matchedRuleId: string | null;
  reason: string;
  latencyMs: number;
}

export function useTestRouting() {
  return useMutation({
    mutationFn: async (text: string): Promise<RoutingTestResult | { error: string; latencyMs?: number }> => {
      const r = await fetch(apiUrl("/api/model-configs/routing/test"), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      return (await r.json()) as RoutingTestResult;
    },
  });
}
