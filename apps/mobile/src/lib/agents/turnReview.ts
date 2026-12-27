import { useEffect, useRef, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import type { AgentRuntimeStatus } from "@overtchat/agent-bridge";
import { getApiBase } from "@/lib/api";
import { findAgentSession, groupWorkspaces } from "@/lib/agents/workspaces";
import { fetchAgentConnections } from "@/lib/queries/agents";
import { queryKeys } from "@/lib/queries/keys";
import { recordAgentTurn, useStoreReviewPrompt } from "@/lib/storeReview";

/**
 * Counts agent turns toward the rating prompt as chat replies are. A turn
 * counts when its result is seen, also one that finished while the person was
 * away, but only one that finishes in front of them is a moment to ask.
 *
 * Whether a turn completed, failed or was stopped is the connector's to say,
 * so it is read from the session list and not guessed from the status.
 * `status` is the live one: undefined while the session is not connected.
 */
export function useAgentTurnReview(
  id: string,
  status: AgentRuntimeStatus | undefined,
  quiet: boolean,
) {
  const queryClient = useQueryClient();
  const [finishedAt, setFinishedAt] = useState(0);
  const sawItRun = useRef(false);
  useEffect(() => {
    const watched = sawItRun.current;
    sawItRun.current = status === "running";
    if (status === undefined || status === "running") return;
    void queryClient
      .fetchQuery({
        queryKey: queryKeys.agentConnections(getApiBase()),
        queryFn: fetchAgentConnections,
        staleTime: 0,
        retry: false,
      })
      .then((connections) => {
        const turn = findAgentSession(groupWorkspaces(connections), id)?.item
          .session.lastTurn;
        if (turn && recordAgentTurn(turn) && watched) setFinishedAt(Date.now());
      })
      // Counted the next time the session is opened.
      .catch(() => {});
  }, [id, status, queryClient]);
  useStoreReviewPrompt(finishedAt, quiet);
}
