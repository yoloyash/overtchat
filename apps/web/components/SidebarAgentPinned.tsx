"use client";

import { useState } from "react";
import { Accessibility, PointerActivationConstraints } from "@dnd-kit/dom";
import { move } from "@dnd-kit/helpers";
import { DragDropProvider, PointerSensor } from "@dnd-kit/react";
import { useSortable } from "@dnd-kit/react/sortable";
import { Pin } from "lucide-react";
import { useTranslation } from "react-i18next";
import { AgentSessionGroup } from "@/components/agents/AgentSessionGroup";
import { AgentSessionRow } from "@/components/agents/AgentSessionRow";
import { toast } from "@/components/ui/toast";
import type { AgentAttentionItem } from "@/lib/agents/attention";
import { useSetAgentSessionPin } from "@/lib/queries/agentSessionPin";
import { useLocalStorage } from "@/lib/useLocalStorage";

const COLLAPSED_KEY = "overtchat:agent-pinned-collapsed";

// A row is dragged with a mouse, once it has moved far enough not to be a
// click. A long press on a touch screen opens the row's menu instead.
const sensors = [
  PointerSensor.configure({
    activationConstraints: () => [
      new PointerActivationConstraints.Distance({ value: 5 }),
    ],
    preventActivation: (event) =>
      event.pointerType !== "mouse" ||
      (event.target instanceof Element &&
        event.target.closest("button") !== null),
  }),
];

/**
 * The pinned sessions, above the rest of the list in either grouping, in the
 * order their owner dragged them into.
 */
export function SidebarAgentPinned({
  items,
  now,
  className,
}: {
  items: AgentAttentionItem[];
  now: number;
  className?: string;
}) {
  const { t } = useTranslation();
  const [collapsed, setCollapsed] = useLocalStorage<unknown>(
    COLLAPSED_KEY,
    false,
  );
  const setPin = useSetAgentSessionPin();
  // The rows as they were picked up, then as they were dropped until the
  // list agrees. A refetch must not replace nodes dnd-kit is moving.
  const [held, setHeld] = useState<AgentAttentionItem[] | null>(null);
  const rows = held ?? items;
  if (items.length === 0) return null;
  return (
    <DragDropProvider
      sensors={sensors}
      // The rows are links in a list, and nothing here drags by keyboard.
      plugins={(defaults) =>
        defaults.filter((plugin) => plugin !== Accessibility)
      }
      onDragStart={() => setHeld(items)}
      onDragEnd={(event) => {
        const ids = rows.map(({ item }) => item.session.id);
        const moved = move(ids, event);
        const sessionId = event.operation.source?.id;
        const index = moved.findIndex((id) => id === sessionId);
        if (
          event.canceled ||
          index === -1 ||
          moved.every((id, at) => id === ids[at])
        ) {
          setHeld(null);
          return;
        }
        setHeld(moved.map((id) => rows[ids.indexOf(id)]!));
        setPin.mutate(
          {
            sessionId: moved[index]!,
            change: { pinned: true, before: moved[index + 1] ?? null },
          },
          {
            onError: (error) => toast.error({ title: error.message }),
            onSettled: () => setHeld(null),
          },
        );
      }}
    >
      <AgentSessionGroup
        className={className}
        label={t("sidebar.sections.pinned")}
        icon={<Pin aria-hidden="true" className="size-3.5" />}
        collapsed={collapsed === true}
        onToggle={() => setCollapsed(collapsed !== true)}
      >
        {rows.map((entry, index) => (
          <PinnedRow
            key={entry.item.session.id}
            entry={entry}
            index={index}
            now={now}
            sortable={rows.length > 1}
          />
        ))}
      </AgentSessionGroup>
    </DragDropProvider>
  );
}

function PinnedRow({
  entry,
  index,
  now,
  sortable,
}: {
  entry: AgentAttentionItem;
  index: number;
  now: number;
  sortable: boolean;
}) {
  const { ref, isDragSource, isDropping } = useSortable({
    id: entry.item.session.id,
    index,
    disabled: !sortable,
  });
  return (
    <AgentSessionRow
      entry={entry}
      now={now}
      context="all"
      rowRef={ref}
      dragging={isDragSource || isDropping}
    />
  );
}
