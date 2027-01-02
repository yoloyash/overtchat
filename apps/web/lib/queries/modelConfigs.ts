"use client";

import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { i18n } from "@overtchat/shared/i18n";
import { modelConfigKeys } from "@/lib/queries/keys";
import type {
  AdminModelConfig,
  AdminModelUserCredential,
  ModelConfigInput,
  ModelUserCredentialWrite,
  PublicModelConfig,
} from "@/lib/model-config/schema";
import type { ModelRouterInput } from "@/lib/model-config/router";
import { CLIENT_HEADER, apiError } from "@overtchat/shared";
import { apiUrl, getApiOrigin } from "@/lib/api-url";

/**
 * Pages served by this server identify themselves here. Bundled clients make
 * cross-origin requests, where the header would need a CORS preflight that
 * older servers reject; the desktop app adds it in its main process instead.
 */
function adminHeaders(): Record<string, string> {
  return getApiOrigin() ? {} : { [CLIENT_HEADER]: "web" };
}

export function useModelConfigs() {
  return useQuery({
    queryKey: modelConfigKeys.publicList(),
    queryFn: async (): Promise<PublicModelConfig[]> => {
      const r = await fetch(apiUrl("/api/model-configs"));
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const json = (await r.json()) as { modelConfigs: PublicModelConfig[] };
      return json.modelConfigs;
    },
  });
}

export const adminModelConfigsQuery = queryOptions({
  queryKey: modelConfigKeys.adminList(),
  queryFn: async (): Promise<AdminModelConfig[]> => {
    // Routers are listed for this client, which edits them as routers.
    const r = await fetch(apiUrl("/api/model-configs?admin=1&routers=1"), {
      headers: adminHeaders(),
    });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const json = (await r.json()) as { modelConfigs: AdminModelConfig[] };
    return json.modelConfigs;
  },
});

export function useAdminModelConfigs() {
  return useQuery(adminModelConfigsQuery);
}

function invalidateAll(qc: ReturnType<typeof useQueryClient>) {
  qc.invalidateQueries({ queryKey: modelConfigKeys.all() });
  qc.invalidateQueries({ queryKey: ["capabilities", "public"] });
}

export function useCreateModelConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (input: ModelConfigInput) => {
      const r = await fetch(apiUrl("/api/model-configs"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...adminHeaders() },
        body: JSON.stringify(input),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? `HTTP ${r.status}`);
      }
    },
    onSuccess: () => invalidateAll(qc),
  });
}

/** Adds several chat models as one change: all of them are saved, or none. */
export function useCreateModelConfigs() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (modelConfigs: ModelConfigInput[]) => {
      const r = await fetch(apiUrl("/api/model-configs/bulk"), {
        method: "POST",
        headers: { "Content-Type": "application/json", ...adminHeaders() },
        body: JSON.stringify({ modelConfigs }),
      });
      // A server from before this route answers for `/api/model-configs/[id]`.
      if (r.status === 404 || r.status === 405)
        throw new Error(i18n.t("models.toast.severalNeedServerUpdate"));
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? `HTTP ${r.status}`);
      }
    },
    onSuccess: () => invalidateAll(qc),
  });
}

export function useUpdateModelConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      input,
    }: {
      id: string;
      input: ModelConfigInput;
    }) => {
      const r = await fetch(apiUrl(`/api/model-configs/${id}`), {
        method: "PATCH",
        headers: { "Content-Type": "application/json", ...adminHeaders() },
        body: JSON.stringify(input),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? `HTTP ${r.status}`);
      }
    },
    onSuccess: () => invalidateAll(qc),
  });
}

export function useCreateModelRouter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ModelRouterInput) =>
      saveModelRouter("/api/model-configs/routers", "POST", input),
    onSuccess: () => invalidateAll(qc),
  });
}

export function useUpdateModelRouter() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: ModelRouterInput }) =>
      saveModelRouter(`/api/model-configs/routers/${id}`, "PUT", input),
    onSuccess: () => invalidateAll(qc),
  });
}

async function saveModelRouter(
  path: string,
  method: "POST" | "PUT",
  input: ModelRouterInput,
) {
  const r = await fetch(apiUrl(path), {
    method,
    headers: { "Content-Type": "application/json", ...adminHeaders() },
    body: JSON.stringify(input),
  });
  // The server names the model a router cannot use; that is worth showing.
  if (!r.ok) {
    throw apiError(
      r.status,
      await r.json().catch(() => null),
      i18n.t("models.router.saveFailed"),
    );
  }
}

export function useDeleteModelConfig() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (id: string) => {
      const r = await fetch(apiUrl(`/api/model-configs/${id}`), { method: "DELETE" });
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
    },
    onSuccess: () => invalidateAll(qc),
  });
}

export function useReorderModels() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (modelIds: string[]) => {
      const response = await fetch(apiUrl("/api/model-configs/order"), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelIds }),
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error(body.error ?? i18n.t("models.toast.reorderFailed"));
      }
    },
    onSettled: () => qc.invalidateQueries({ queryKey: modelConfigKeys.all() }),
  });
}

export function useSetTaskModel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (modelConfigId: string | null) => {
      const r = await fetch(apiUrl("/api/model-configs/task-model"), {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...adminHeaders() },
        body: JSON.stringify({ modelConfigId }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? `HTTP ${r.status}`);
      }
    },
    onSuccess: (_data, modelConfigId) => {
      qc.setQueryData<AdminModelConfig[]>(
        modelConfigKeys.adminList(),
        (current) =>
          current?.map((model) => ({
            ...model,
            taskModel: model.id === modelConfigId,
          })),
      );
      invalidateAll(qc);
    },
  });
}

export function useSetDefaultImageModel() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (modelConfigId: string) => {
      const r = await fetch(apiUrl("/api/model-configs/image-default"), {
        method: "PUT",
        headers: { "Content-Type": "application/json", ...adminHeaders() },
        body: JSON.stringify({ modelConfigId }),
      });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? `HTTP ${r.status}`);
      }
    },
    onSuccess: (_data, modelConfigId) => {
      qc.setQueryData<AdminModelConfig[]>(
        modelConfigKeys.adminList(),
        (current) =>
          current?.map((model) => ({
            ...model,
            imageDefault: model.id === modelConfigId,
          })),
      );
      invalidateAll(qc);
    },
  });
}

export type ModelHealth =
  | { ok: true; elapsedMs: number }
  | { ok: false; error: string; elapsedMs: number };

export function useModelHealth(id: string) {
  return useQuery({
    queryKey: modelConfigKeys.health(id),
    enabled: false,
    staleTime: 5 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    retry: false,
    queryFn: async (): Promise<ModelHealth> => {
      const r = await fetch(apiUrl(`/api/model-configs/${id}/health`), {
        method: "POST",
      });
      if (!r.ok) {
        return {
          ok: false,
          error: `HTTP ${r.status}`,
          elapsedMs: 0,
        };
      }
      return (await r.json()) as ModelHealth;
    },
  });
}

export function useModelUserCredentials(id: string, enabled = true) {
  return useQuery({
    queryKey: modelConfigKeys.credentials(id),
    enabled,
    queryFn: async (): Promise<AdminModelUserCredential[]> => {
      const r = await fetch(apiUrl(`/api/model-configs/${id}/credentials`));
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      const json = (await r.json()) as {
        credentials: AdminModelUserCredential[];
      };
      return json.credentials;
    },
  });
}

/** Set or remove (`input: null`) one user's credential for a per-user model. */
export function useSetModelUserCredential(id: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      userId,
      input,
    }: {
      userId: string;
      input: ModelUserCredentialWrite | null;
    }) => {
      const r = await fetch(
        apiUrl(`/api/model-configs/${id}/credentials/${encodeURIComponent(userId)}`),
        input
          ? {
              method: "PUT",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify(input),
            }
          : { method: "DELETE" },
      );
      if (!r.ok && !(input === null && r.status === 404)) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        throw new Error(j.error ?? `HTTP ${r.status}`);
      }
    },
    onSuccess: () => invalidateAll(qc),
  });
}
