"use client";

import { useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { Pencil } from "lucide-react";
import { Palette, type PaletteRow } from "@/components/Palette";
import { groupByDate } from "@/lib/dateGroups";
import { useChats } from "@/lib/queries/chats";
import { useChatsSearch } from "@/lib/queries/search";

type Chat = { id: string; title: string | null; updatedAt: number };

function renderSnippet(snippet: string) {
  let highlighted = false;
  return snippet.split(/(<\/?mark>)/g).map((part, i) => {
    if (part === "<mark>") {
      highlighted = true;
      return null;
    }
    if (part === "</mark>") {
      highlighted = false;
      return null;
    }
    if (!part) return null;
    return highlighted ? <mark key={i}>{part}</mark> : part;
  });
}

export function SearchChatsPalette({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const { data: allChats = [] } = useChats();
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 150);
    return () => clearTimeout(t);
  }, [query]);

  const search = useChatsSearch(debouncedQuery);

  const close = useCallback(() => {
    setQuery("");
    setDebouncedQuery("");
    onOpenChange(false);
  }, [onOpenChange]);

  const q = query.trim();
  const debouncedQ = debouncedQuery.trim();
  const showingResults = q.length >= 2;
  // The search for what is typed has its answer, fresh or kept from before.
  const answered =
    showingResults &&
    q === debouncedQ &&
    search.data !== undefined &&
    !search.isPlaceholderData;
  // It has none and none is coming: the request failed, or waits for a
  // connection.
  const failed =
    showingResults &&
    q === debouncedQ &&
    !answered &&
    (search.isError || search.isPaused);
  // What is typed has not been searched yet: `hits` are an earlier query's.
  const pending = showingResults && !answered && !failed;
  const hits =
    debouncedQ.length >= 2 && !failed ? (search.data ?? null) : null;

  const chats: Chat[] = useMemo(
    () =>
      allChats.map((c) => ({
        id: c.id,
        title: c.title,
        updatedAt: c.updatedAt,
      })),
    [allChats],
  );

  const rows: PaletteRow[] = useMemo(() => {
    const out: PaletteRow[] = [];

    if (q.length < 2) {
      out.push({
        kind: "item",
        id: "new",
        className: "flex items-center gap-2",
        content: (
          <>
            <Pencil className="size-4 shrink-0 text-muted-foreground" />
            <span>{t("sidebar.nav.newChat")}</span>
          </>
        ),
        onSelect: () => {
          close();
          void navigate({ to: "/" });
        },
      });
      for (const group of groupByDate(chats, t)) {
        out.push({ kind: "label", id: `label:${group.key}`, label: group.label });
        for (const chat of group.items) {
          out.push({
            kind: "item",
            id: `chat:${chat.id}`,
            className: "flex items-center gap-2 truncate",
            content: (
              <span className="truncate">
                {chat.title ?? t("common.states.untitled")}
              </span>
            ),
            onSelect: () => {
              close();
              void navigate({ to: "/chat/$id", params: { id: chat.id } });
            },
          });
        }
      }
      return out;
    }

    // A search lists what it found and nothing else, so Enter opens the first hit.
    if (hits && hits.length) {
      out.push({
        kind: "label",
        id: "label:results",
        label: t("sidebar.searchPalette.results"),
      });
      for (const hit of hits) {
        out.push({
          kind: "item",
          id: `hit:${hit.chatId}:${hit.messageId ?? "title"}`,
          className: "flex flex-col items-start gap-0.5",
          content: (
            <>
              <span className="truncate w-full">
                {hit.title ?? t("common.states.untitled")}
              </span>
              {hit.snippet && (
                <span className="line-clamp-2 text-xs text-muted-foreground [&_mark]:bg-transparent [&_mark]:font-medium [&_mark]:text-foreground">
                  {renderSnippet(hit.snippet)}
                </span>
              )}
            </>
          ),
          onSelect: () => {
            close();
            void navigate({
              to: "/chat/$id",
              params: { id: hit.chatId },
              hash: hit.messageId ? `m-${hit.messageId}` : undefined,
            });
          },
        });
      }
    }
    return out;
  }, [chats, close, hits, navigate, q, t]);

  const emptyResults = answered && hits?.length === 0;

  return (
    <Palette
      open={open}
      onOpenChange={(next) => (next ? onOpenChange(true) : close())}
      title={t("sidebar.nav.searchChats")}
      placeholder={t("sidebar.searchPalette.placeholder")}
      query={query}
      onQueryChange={setQuery}
      rows={rows}
      // Hits of the query before this one stay in view until its own arrive.
      pending={pending}
    >
      {pending && !hits?.length && (
        <p className="px-2 py-4 text-center text-xs text-muted-foreground">
          {t("common.states.searching")}
        </p>
      )}
      {failed && (
        <p className="px-2 py-4 text-center text-xs text-muted-foreground">
          {t("common.errors.requestFailed")}
        </p>
      )}
      {emptyResults && (
        <p className="px-2 py-4 text-center text-xs text-muted-foreground">
          {t("sidebar.searchPalette.noMatches", { query: q })}
        </p>
      )}
    </Palette>
  );
}
