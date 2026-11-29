"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AgentConnectionListItem } from "@overtchat/agent-bridge";
import { apiError } from "@overtchat/shared";
import type { AgentSessionPinChange } from "@overtchat/shared/agent-attention";
import { i18n } from "@overtchat/shared/i18n";
import { withAgentSessionPin } from "@/lib/agents/sidebar";
import { apiUrl } from "@/lib/api-url";
import { agentConnectionKeys } from "@/lib/queries/keys";

type PinChange = { sessionId: string; change: AgentSessionPinChange };

async function putAgentSessionPin({ sessionId, change }: PinChange) {
  const response = await fetch(apiUrl(`/api/agent-sessions/${sessionId}/pin`), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(change),
  });
  if (!response.ok) {
    throw apiError(
      response.status,
      await response.json().catch(() => null),
      i18n.t("agents.errors.pinSaveFailed"),
    );
  }
}

/** Pins or unpins a session, or moves it among the pinned sessions. */
export function useSetAgentSessionPin() {
  const queryClient = useQueryClient();
  const apply = ({ sessionId, change }: PinChange) =>
    queryClient.setQueryData<AgentConnectionListItem[]>(
      agentConnectionKeys.list(),
      (current) =>
        current ? withAgentSessionPin(current, sessionId, change) : current,
    );
  return useMutation({
    mutationFn: putAgentSessionPin,
    onMutate: async (change) => {
      // A list fetched before the change would undo it.
      await queryClient.cancelQueries({ queryKey: agentConnectionKeys.list() });
      apply(change);
    },
    onSuccess: (_result, change) => apply(change),
    onError: () =>
      queryClient.invalidateQueries({ queryKey: agentConnectionKeys.list() }),
  });
}
