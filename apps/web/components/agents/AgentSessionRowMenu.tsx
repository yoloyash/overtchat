"use client";

import {
  useState,
  useSyncExternalStore,
  type ReactNode,
  type Ref,
} from "react";
import { writeText as clipboardWriteText } from "clipboard-polyfill";
import { ContextMenu } from "@base-ui/react/context-menu";
import { useRouter } from "@tanstack/react-router";
import {
  Archive,
  Check,
  CircleDot,
  Copy,
  ExternalLink,
  Hash,
  Pencil,
  Pin,
  PinOff,
  SquarePen,
} from "lucide-react";
import { useTranslation } from "react-i18next";
import {
  agentProviderMetadata,
  type AgentProviderId,
} from "@overtchat/agent-bridge";
import { RenameAgentSessionDialog } from "@/components/agents/AgentSessionDialogs";
import { useSidebar } from "@/components/sidebar-context";
import { toast } from "@/components/ui/toast";
import {
  agentSessionCanPin,
  agentSessionCanToggleRead,
  agentSessionHasUnseenTurn,
  agentSessionIsPinned,
  type AgentAttentionItem,
} from "@/lib/agents/attention";
import { agentSessionDisplayTitle } from "@/lib/agents/sidebar";
import { desktopBridge } from "@/lib/desktop";
import { motionClasses } from "@/lib/motion";
import { agentSessionBusyForArchive } from "@overtchat/shared/agent-attention";
import { useSetAgentSessionArchive } from "@/lib/queries/agentSessionArchive";
import { useSetAgentSessionPin } from "@/lib/queries/agentSessionPin";
import { useSetAgentSessionRead } from "@/lib/queries/agentSessionRead";
import { useAgentSessionCommand } from "@/lib/queries/agentSessions";
import { cn } from "@/lib/utils";

const itemClass =
  "flex min-h-9 cursor-pointer items-center gap-2 rounded-md px-2.5 outline-none motion-colors data-[highlighted]:bg-accent";
const iconClass = "size-3.5 shrink-0 text-muted-foreground";

/**
 * A session's row, as the `<li>` it is, with the session's actions on a right
 * click, a long press or the keyboard's menu key.
 */
export function AgentSessionRowMenu({
  entry,
  className,
  rowRef,
  dragging = false,
  children,
}: {
  entry: AgentAttentionItem;
  className?: string;
  rowRef?: Ref<HTMLLIElement>;
  /** Whether the row is being dragged or is sliding into place. */
  dragging?: boolean;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  // Inside the phone drawer the menu has to portal into it; see AccountMenu.
  const { drawerRef } = useSidebar();
  return (
    <ContextMenu.Root>
      <ContextMenu.Trigger
        render={
          <li
            ref={rowRef}
            data-dragging={dragging || undefined}
            className={className}
          />
        }
      >
        {children}
      </ContextMenu.Trigger>
      <ContextMenu.Portal container={drawerRef}>
        <ContextMenu.Positioner
          className="z-50 outline-none"
          collisionAvoidance={{ side: "flip", align: "shift", fallbackAxisSide: "end" }}
        >
          <ContextMenu.Popup
            aria-label={t("agents.session.actions")}
            className={cn(
              "w-56 rounded-lg border bg-popover p-1 text-sm text-popover-foreground shadow-md outline-none",
              motionClasses.popup,
            )}
          >
            {/* Mounted only while the menu is open, so rows stay cheap. */}
            <MenuItems entry={entry} />
          </ContextMenu.Popup>
        </ContextMenu.Positioner>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}

function MenuItems({ entry }: { entry: AgentAttentionItem }) {
  const { t } = useTranslation();
  const router = useRouter();
  const { closeMobile } = useSidebar();
  const setRead = useSetAgentSessionRead();
  const archive = useSetAgentSessionArchive();
  const setPin = useSetAgentSessionPin();
  const { item, group, state } = entry;
  const { session, provider } = item;
  const unseen = agentSessionHasUnseenTurn(session);
  const pinned = agentSessionIsPinned(session);

  async function copy(
    value: string,
    successTitle: string,
    errorTitle: string,
  ) {
    try {
      await clipboardWriteText(value);
      toast.success({ title: successTitle });
    } catch {
      toast.error({ title: errorTitle });
    }
  }

  return (
    <>
      {session.archivedAt !== undefined && (
        <ContextMenu.Item className={itemClass}
          disabled={archive.isPending || (session.archivedAt === null && agentSessionBusyForArchive(session))}
          onClick={() => archive.mutate({ id: session.id, archived: session.archivedAt == null })}>
          <Archive aria-hidden="true" className={iconClass} />
          {t(session.archivedAt == null ? "agents.session.archive" : "agents.session.restore")}
        </ContextMenu.Item>
      )}
      {agentSessionCanToggleRead(session, state) && (
        <ContextMenu.Item
          onClick={() => setRead.mutate({ sessionId: session.id, read: unseen })}
          className={itemClass}
        >
          {unseen ? (
            <Check aria-hidden="true" className={iconClass} />
          ) : (
            <CircleDot aria-hidden="true" className={iconClass} />
          )}
          {unseen
            ? t("agents.sessionState.markRead")
            : t("agents.sessionState.markUnread")}
        </ContextMenu.Item>
      )}
      {agentSessionCanPin(session) && (
        <ContextMenu.Item
          onClick={() =>
            setPin.mutate(
              { sessionId: session.id, change: { pinned: !pinned } },
              { onError: (error) => toast.error({ title: error.message }) },
            )
          }
          className={itemClass}
        >
          {pinned ? (
            <PinOff aria-hidden="true" className={iconClass} />
          ) : (
            <Pin aria-hidden="true" className={iconClass} />
          )}
          {pinned ? t("agents.session.unpin") : t("agents.session.pin")}
        </ContextMenu.Item>
      )}
      {agentProviderMetadata(provider).capabilities.renameSession !== false && (
        <ContextMenu.Item
          onClick={() => {
            closeMobile();
            setRenameTarget({
              sessionId: session.id,
              provider,
              name: agentSessionDisplayTitle(session) ?? "",
            });
          }}
          className={itemClass}
        >
          <Pencil aria-hidden="true" className={iconClass} />
          {t("agents.session.rename")}
        </ContextMenu.Item>
      )}
      <ContextMenu.Item
        onClick={() => {
          closeMobile();
          void router.navigate({
            to: "/agents/new",
            search: { workspaceId: item.workspaceId, provider },
          });
        }}
        className={itemClass}
      >
        <SquarePen aria-hidden="true" className={iconClass} />
        <span className="truncate">
          {t("agents.session.newSessionIn", { workspace: group.name })}
        </span>
      </ContextMenu.Item>
      <ContextMenu.Separator className="my-1 h-px bg-border" />
      <ContextMenu.Item
        onClick={() =>
          void copy(
            group.path,
            t("agents.session.workspacePathCopied"),
            t("agents.session.workspacePathCopyFailed"),
          )
        }
        className={itemClass}
      >
        <Copy aria-hidden="true" className={iconClass} />
        {t("agents.session.copyWorkspacePath")}
      </ContextMenu.Item>
      {session.providerSessionId && (
        <ContextMenu.Item
          onClick={() =>
            void copy(
              session.providerSessionId,
              t("agents.session.sessionIdCopied"),
              t("agents.session.sessionIdCopyFailed"),
            )
          }
          className={itemClass}
        >
          <Hash aria-hidden="true" className={iconClass} />
          {t("agents.session.copySessionId")}
        </ContextMenu.Item>
      )}
      {/* The browser's own menu had this. The desktop app's did not, and its
          windows only open pages the server serves. */}
      {!desktopBridge() && (
        <>
          <ContextMenu.Separator className="my-1 h-px bg-border" />
          <ContextMenu.Item
            onClick={() =>
              window.open(
                router.buildLocation({
                  to: "/agents/$id",
                  params: { id: session.id },
                }).href,
                "_blank",
                "noopener,noreferrer",
              )
            }
            className={itemClass}
          >
            <ExternalLink aria-hidden="true" className={iconClass} />
            {t("agents.session.openInNewTab")}
          </ContextMenu.Item>
        </>
      )}
    </>
  );
}

type RenameTarget = {
  sessionId: string;
  provider: AgentProviderId;
  name: string;
};

let renameTarget: RenameTarget | null = null;
const renameListeners = new Set<() => void>();

function setRenameTarget(next: RenameTarget | null) {
  renameTarget = next;
  for (const listener of renameListeners) listener();
}

function subscribeToRenameTarget(listener: () => void) {
  renameListeners.add(listener);
  return () => {
    renameListeners.delete(listener);
  };
}

/**
 * The rename dialog for whichever row asked for it, mounted once for the
 * page. A row cannot own it: the row leaves its list when a finished turn
 * files it under another group, and the phone drawer closes under the dialog.
 */
export function AgentSessionRenameHost() {
  const target = useSyncExternalStore(
    subscribeToRenameTarget,
    () => renameTarget,
    () => null,
  );
  return target ? (
    <RenameFromRow
      key={target.sessionId}
      target={target}
      onClose={() => setRenameTarget(null)}
    />
  ) : null;
}

/**
 * The name lives in the agent's own session, so renaming goes through the
 * connector, which starts the session if it is idle.
 */
function RenameFromRow({
  target,
  onClose,
}: {
  target: RenameTarget;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const command = useAgentSessionCommand(target.sessionId);
  const [error, setError] = useState("");
  const providerLabel = agentProviderMetadata(target.provider).label;
  return (
    <RenameAgentSessionDialog
      providerLabel={providerLabel}
      open
      initialName={target.name}
      pending={command.isPending}
      error={error}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      onSubmit={(name) => {
        setError("");
        command.mutate(
          { type: "set_session_name", name },
          {
            onSuccess: () => {
              toast.success({ title: t("agents.session.renamedToast") });
              onClose();
            },
            onError: (cause) =>
              setError(
                cause instanceof Error
                  ? cause.message
                  : t("agents.session.commandFailedPeriod", {
                      provider: providerLabel,
                    }),
              ),
          },
        );
      }}
    />
  );
}
