import type { TFunction } from "i18next";
import {
  agentSessionCanPin,
  agentSessionCanToggleRead,
  agentSessionHasUnseenTurn,
  agentSessionIsPinned,
} from "@overtchat/shared/agent-attention";
import type { AgentMenuItem } from "@/components/agents/AgentMenu";
import type { AgentAttentionItem } from "@/lib/agents/attention";

export type AgentSessionRowMenuInput = {
  entry: AgentAttentionItem;
  /** Renaming lives in the session, so a provider without it has no row. */
  renameSupported: boolean;
  onSetRead: (read: boolean) => void;
  onSetPinned: (pinned: boolean) => void;
  onRename: () => void;
  onOpenWorkspace: () => void;
};

/** A drawer row's actions, in order, with their availability. */
export function agentSessionRowMenuItems(
  input: AgentSessionRowMenuInput,
  t: TFunction,
): AgentMenuItem[] {
  const { session } = input.entry.item;
  const unseen = agentSessionHasUnseenTurn(session);
  const items: AgentMenuItem[] = [];
  if (agentSessionCanToggleRead(session, input.entry.state)) {
    items.push({
      key: "read",
      label: unseen
        ? t("agents.sessionState.markRead")
        : t("agents.sessionState.markUnread"),
      icon: unseen ? "checkmark-outline" : "ellipse-outline",
      onSelect: () => input.onSetRead(unseen),
    });
  }
  // A server that predates pinning has nothing to pin with.
  if (agentSessionCanPin(session)) {
    const pinned = agentSessionIsPinned(session);
    items.push({
      key: "pin",
      label: pinned ? t("agents.session.unpin") : t("agents.session.pin"),
      icon: "pin-outline",
      onSelect: () => input.onSetPinned(!pinned),
    });
  }
  if (input.renameSupported) {
    items.push({
      key: "rename",
      label: t("agents.session.rename"),
      icon: "pencil-outline",
      onSelect: input.onRename,
    });
  }
  items.push({
    key: "workspace",
    label: t("sidebar.mobile.agents.openWorkspace"),
    icon: "folder-open-outline",
    onSelect: input.onOpenWorkspace,
  });
  return items;
}
