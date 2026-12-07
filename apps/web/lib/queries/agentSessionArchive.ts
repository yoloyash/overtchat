"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiError } from "@overtchat/shared";
import { i18n } from "@overtchat/shared/i18n";
import { apiUrl } from "@/lib/api-url";
import { toast } from "@/components/ui/toast";
import { agentConnectionKeys } from "./keys";

export function useSetAgentSessionArchive() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, archived }: { id: string; archived: boolean }) => {
      const response = await fetch(apiUrl(`/api/agent-sessions/${encodeURIComponent(id)}/archive`), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ archived }),
      });
      if (!response.ok) throw apiError(response.status, await response.json().catch(() => null), i18n.t("agents.session.archiveFailed"));
    },
    onError: (error) => toast.error({ title: error.message }),
    onSettled: () => client.invalidateQueries({ queryKey: agentConnectionKeys.list() }),
  });
}
