"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type RefObject,
} from "react";
import { useTranslation } from "react-i18next";
import {
  agentHistoryAnchor,
  type AgentHistorySearchMatch,
} from "@overtchat/agent-bridge";
import {
  agentFindOccurrenceTotal,
  agentFindRows,
  agentFindSearchCovers,
  collectAgentFindMatches,
  initialAgentFindIndex,
  lastAgentFindIndexBefore,
  resolveAgentFindIndex,
  stepAgentFindIndex,
  unloadedAgentFindMatches,
  type AgentFindMatch,
  type AgentFindRow,
} from "@/lib/agents/find";
import type { AgentTranscriptItem } from "@/lib/agents/presentation";
import { collectChatFindRanges } from "@/lib/chat/find";
import {
  CHAT_FIND_ACTIVE_HIGHLIGHT,
  CHAT_FIND_HIGHLIGHT,
  CHAT_FIND_REVEAL_MAX_MS,
  CHAT_FIND_REVEAL_SETTLE_MS,
  CHAT_FIND_SCROLL_KEYS,
  isTextEntry,
  revealHorizontally,
  selectedTranscriptText,
  supportsHighlights,
  verticalRevealDelta,
} from "@/lib/chat/find-dom";
import { useAgentSessionSearch } from "@/lib/queries/agentSessions";

/** Marks the rendered row of a transcript item find searches, by item key. */
export const AGENT_FIND_ROW_ATTRIBUTE = "data-agent-find-row";
// Panes with a find of their own: the terminal, and the files the browser's
// find reads.
const FIND_ELSEWHERE = "[role=dialog], [data-agent-find-elsewhere]";
// How long a history load may take to show as started before it counts as lost.
const LOAD_START_TIMEOUT_MS = 5_000;

type Selection = {
  query: string;
  key: string;
  occurrence: number;
  direction: 1 | -1;
};
type RenderedCount = { text: string; query: string; count: number };
/**
 * A move to a match in messages not loaded yet: history loads back to the
 * `target` message, then the match is picked among what arrived. Going back,
 * that is the last match above `boundary`, the first row loaded before.
 */
type Step =
  | { direction: 1 | -1; target: number; boundary: string | null }
  /**
   * A move from a match whose message is no longer loaded, which a finished
   * turn does to the pages loaded above its window: history loads back to that
   * message, and the move is made from there.
   */
  | { direction: 1 | -1; restore: Selection }
  /**
   * A move past either end of the loaded matches: to the nearest match in
   * older messages, or around to the other end. It waits for the older
   * messages to be searched, since which it is depends on what they hold.
   */
  | { direction: 1 | -1; outward: true };
/** What the transcript holds as of the latest render, for a step in flight. */
type Loaded = {
  offset: number;
  items: readonly AgentTranscriptItem[];
  rows: readonly AgentFindRow[];
  matches: readonly AgentFindMatch[];
  unloaded: readonly AgentHistorySearchMatch[];
  /** Whether every match in older messages is known. */
  settled: boolean;
  /** How older messages load, while there are any. */
  older: { loading: boolean; error?: string; load: () => void } | undefined;
};

function findRow(scrollElement: HTMLElement, key: string) {
  return scrollElement.querySelector<HTMLElement>(
    `[${AGENT_FIND_ROW_ATTRIBUTE}="${CSS.escape(key)}"]`,
  );
}

function firstVisibleRowKey(scrollElement: HTMLElement) {
  const top = scrollElement.getBoundingClientRect().top;
  for (const row of scrollElement.querySelectorAll<HTMLElement>(
    `[${AGENT_FIND_ROW_ATTRIBUTE}]`,
  )) {
    if (row.getBoundingClientRect().bottom > top) {
      return row.getAttribute(AGENT_FIND_ROW_ATTRIBUTE);
    }
  }
  return null;
}

/**
 * Find in an agent session. ⌘F/Ctrl+F opens it. Matches in the loaded
 * transcript come from its text, corrected by each row's rendered text; the
 * session's connector reports the matches in older messages, which load only
 * when the reader steps to one. Only user actions (a new query, Enter, ⌘G)
 * move the view, and any scroll input by the reader stops that movement.
 */
export function useAgentFind({
  sessionId,
  items,
  liveKey,
  history,
  scrollRef,
  onSelect,
  anchor: cursor,
}: {
  sessionId: string;
  /** The whole loaded transcript, including rows a turn fold hides. */
  items: readonly AgentTranscriptItem[];
  /** The reply still streaming, which is searched once it completes. */
  liveKey: string | undefined;
  /** The older-history cursor of the loaded transcript, when there is more. */
  anchor: string | null | undefined;
  history: { loading: boolean; error?: string; load: () => void } | undefined;
  scrollRef: RefObject<HTMLElement | null>;
  /** A match in this row is about to be shown; whatever hides the row opens. */
  onSelect: (key: string) => void;
}) {
  const { t } = useTranslation();
  // A cursor find cannot read is a transcript with nothing older to search.
  const anchor = cursor && agentHistoryAnchor(cursor) ? cursor : null;
  const [open, setOpen] = useState(false);
  const [query, setQueryState] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [selection, setSelection] = useState<Selection | null>(null);
  const [navigation, setNavigation] = useState(0);
  const [focusRequest, setFocusRequest] = useState(0);
  // A step into unloaded history is under way, or stopped on a failed load.
  const [stepping, setStepping] = useState<"loading" | "failed" | null>(null);
  const [renderedCounts, setRenderedCounts] = useState<
    ReadonlyMap<string, RenderedCount>
  >(() => new Map());
  const inputRef = useRef<HTMLInputElement>(null);
  const returnFocusRef = useRef<HTMLElement | null>(null);
  const settledQueryRef = useRef<string | null>(null);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 100);
    return () => clearTimeout(timer);
  }, [query]);

  const searchQuery = open ? debouncedQuery.trim() : "";
  const rows = useMemo(
    () => (searchQuery ? agentFindRows(items, liveKey) : []),
    [items, liveKey, searchQuery],
  );
  const matches = useMemo(
    () =>
      collectAgentFindMatches(rows, searchQuery, (row) => {
        const rendered = renderedCounts.get(row.key);
        return rendered?.text === row.text && rendered.query === searchQuery
          ? rendered.count
          : undefined;
      }),
    [renderedCounts, rows, searchQuery],
  );

  // Older messages are searched from one anchor for as long as that search
  // still describes them, so stepping back through pages does not repeat it.
  const [searchAnchor, setSearchAnchor] = useState<string | null>(null);
  if (
    searchQuery &&
    anchor &&
    anchor !== searchAnchor &&
    !agentFindSearchCovers(searchAnchor, anchor)
  ) {
    setSearchAnchor(anchor);
  }
  const searchesOlder =
    Boolean(searchQuery) && agentFindSearchCovers(searchAnchor, anchor);
  const search = useAgentSessionSearch(
    sessionId,
    searchesOlder ? searchAnchor : null,
    searchQuery,
  );
  const unloaded = useMemo(
    () => unloadedAgentFindMatches(search.data, anchor),
    [anchor, search.data],
  );
  const unloadedTotal = agentFindOccurrenceTotal(unloaded);
  // Whether every match there is to know about is known.
  const olderSettled =
    !anchor || (searchesOlder && (search.isSuccess || search.isError));

  const localIndex =
    selection?.query === searchQuery
      ? resolveAgentFindIndex(matches, rows, selection)
      : -1;
  const activeMatch: AgentFindMatch | undefined = matches[localIndex];

  const offset = agentHistoryAnchor(anchor)?.before ?? 0;
  // With nothing older, a step has no page to wait for.
  const older = anchor ? history : undefined;
  const onSelectRef = useRef(onSelect);
  const loadedRef = useRef<Loaded>({
    offset,
    items,
    rows,
    matches,
    unloaded,
    settled: olderSettled,
    older,
  });
  const commitWaitersRef = useRef<Array<() => void>>([]);
  useLayoutEffect(() => {
    onSelectRef.current = onSelect;
    loadedRef.current = {
      offset,
      items,
      rows,
      matches,
      unloaded,
      settled: olderSettled,
      older,
    };
    const waiters = commitWaitersRef.current;
    commitWaitersRef.current = [];
    for (const resume of waiters) resume();
  });

  const select = useCallback(
    (match: AgentFindMatch | undefined, direction: 1 | -1) => {
      if (!match) return;
      setSelection({
        query: searchQuery,
        key: match.key,
        occurrence: match.occurrence,
        direction,
      });
      setNavigation((current) => current + 1);
      onSelectRef.current(match.key);
    },
    [searchQuery],
  );

  // The step in flight; starting another, a new query, or closing ends it.
  const stepRef = useRef<{ step: Step } | null>(null);
  const cancelStep = useCallback(() => {
    stepRef.current = null;
    setStepping(null);
  }, []);
  // A step belongs to the query it was made for.
  useEffect(() => cancelStep, [cancelStep, searchQuery]);

  /**
   * Loads history back to a step's message, page by page, then selects the
   * match there. A failed load leaves the step waiting to be retried.
   */
  const walk = useCallback(
    async (first: Step) => {
      const run = { step: first };
      stepRef.current = run;
      setStepping("loading");
      // The page this step asked for, by where the transcript began then.
      let request: { offset: number; started: boolean; deadline: number } | null =
        null;
      for (;;) {
        const { older, ...loaded } = loadedRef.current;
        const step = run.step;
        if ("outward" in step) {
          if (!loaded.settled) {
            await new Promise<void>((resume) => {
              commitWaitersRef.current.push(resume);
            });
            if (stepRef.current !== run) return;
            continue;
          }
          const target =
            step.direction === 1 ? loaded.unloaded[0] : loaded.unloaded.at(-1);
          if (!target) {
            select(
              step.direction === 1 ? loaded.matches[0] : loaded.matches.at(-1),
              step.direction,
            );
            break;
          }
          run.step =
            step.direction === 1
              ? { direction: 1, target: target.index, boundary: null }
              : {
                  direction: -1,
                  target: target.index,
                  boundary: loaded.rows[0]?.key ?? null,
                };
          continue;
        }
        const missing =
          "restore" in step
            ? !loaded.items.some(({ key }) => key === step.restore.key)
            : loaded.offset > step.target;
        if (missing && older) {
          if (request && request.offset !== loaded.offset) request = null;
          if (older.loading) {
            if (request) request.started = true;
          } else if (!request) {
            older.load();
            request = {
              offset: loaded.offset,
              started: false,
              deadline: performance.now() + LOAD_START_TIMEOUT_MS,
            };
          } else if (request.started || performance.now() >= request.deadline) {
            // The load ended, or never began, and brought no page.
            setStepping("failed");
            return;
          }
          // The load shows as started a render or two after it is asked for,
          // so one request stands until its page arrives or it is seen to end.
          const waiting = request && !request.started ? request : null;
          await new Promise<void>((resume) => {
            const timer = waiting
              ? setTimeout(resume, waiting.deadline - performance.now())
              : undefined;
            commitWaitersRef.current.push(() => {
              clearTimeout(timer);
              resume();
            });
          });
          if (stepRef.current !== run) return;
          continue;
        }
        if ("restore" in step) {
          // Back where the reader was: the step is made from that place.
          const to = missing
            ? null
            : stepAgentFindIndex(
                loaded.matches,
                loaded.rows,
                step.restore,
                step.direction,
              );
          if (to === null) {
            // That message is gone, so the step starts over from an end.
            select(
              step.direction === 1 ? loaded.matches[0] : loaded.matches.at(-1),
              step.direction,
            );
            break;
          }
          if (to !== -1) {
            select(loaded.matches[to], step.direction);
            break;
          }
          run.step = { direction: step.direction, outward: true };
          request = null;
          continue;
        }
        if (missing) break;
        if (step.direction === 1) {
          select(loaded.matches[0], 1);
          break;
        }
        const boundary = step.boundary
          ? loaded.rows.findIndex(({ key }) => key === step.boundary)
          : -1;
        const index = lastAgentFindIndexBefore(
          loaded.matches,
          boundary === -1 ? loaded.rows.length : boundary,
        );
        if (index !== -1) {
          select(loaded.matches[index], -1);
          break;
        }
        // The connector estimates from a message's source; when the rendered
        // message holds no match after all, the next one back is tried.
        const target = loaded.unloaded.at(-1);
        if (!target) {
          select(loaded.matches.at(-1), -1);
          break;
        }
        run.step = {
          direction: -1,
          target: target.index,
          boundary: loaded.rows[0]?.key ?? null,
        };
        request = null;
      }
      if (stepRef.current === run) cancelStep();
    },
    [cancelStep, select],
  );

  /** Heads for the newest match in the messages not loaded yet. */
  const stepOlder = useCallback(() => {
    const target = unloaded.at(-1);
    if (!target) return false;
    void walk({
      direction: -1,
      target: target.index,
      boundary: rows[0]?.key ?? null,
    });
    return true;
  }, [rows, unloaded, walk]);

  // A new query starts at the match nearest the reader, or, when only older
  // messages hold it, at the newest of those.
  useEffect(() => {
    if (!searchQuery) {
      settledQueryRef.current = null;
      return;
    }
    if (settledQueryRef.current === searchQuery) return;
    // Still typing: what is being searched is about to be replaced.
    if (query.trim() !== searchQuery) return;
    const scrollElement = scrollRef.current;
    if (matches.length && scrollElement) {
      settledQueryRef.current = searchQuery;
      const visibleKey = firstVisibleRowKey(scrollElement);
      const visibleRow = rows.findIndex(({ key }) => key === visibleKey);
      select(matches[initialAgentFindIndex(matches, Math.max(0, visibleRow))], 1);
    } else if (olderSettled) {
      settledQueryRef.current = searchQuery;
      if (!stepOlder()) setSelection(null);
    }
  }, [matches, olderSettled, query, rows, scrollRef, searchQuery, select, stepOlder]);

  // The selected match, when a finished turn took its message out of what is
  // loaded: the next step is made from it, not from the newest match.
  const lost =
    localIndex === -1 &&
    selection?.query === searchQuery &&
    older &&
    !items.some(({ key }) => key === selection.key)
      ? selection
      : null;

  const step = useCallback(
    (direction: 1 | -1) => {
      if (lost) {
        void walk({ direction, restore: lost });
        return;
      }
      const to = localIndex + direction;
      // With nothing selected, forward starts at the first loaded match and
      // back at the last.
      if (localIndex === -1 && matches.length) {
        select(direction === 1 ? matches[0] : matches.at(-1), direction);
      } else if (localIndex !== -1 && to >= 0 && to < matches.length) {
        select(matches[to], direction);
      } else {
        void walk({ direction, outward: true });
      }
    },
    [localIndex, lost, matches, select, walk],
  );

  const move = useCallback(
    (direction: 1 | -1) => {
      // A step loading its page is finished first. One still waiting to learn
      // where to go, or stopped on a failed load, gives way to this one.
      const run = stepRef.current;
      if (stepping === "loading" && !(run && "outward" in run.step)) return;
      if (stepping) cancelStep();
      step(direction);
    },
    [cancelStep, step, stepping],
  );
  const next = useCallback(() => move(1), [move]);
  const previous = useCallback(() => move(-1), [move]);

  /** Tries again the page a step stopped on. */
  const retryStep = useCallback(() => {
    const run = stepRef.current;
    if (run) void walk(run.step);
  }, [walk]);

  const setQuery = useCallback(
    (value: string) => {
      cancelStep();
      setQueryState(value);
    },
    [cancelStep],
  );

  const openFind = useCallback(() => {
    const scrollElement = scrollRef.current;
    const seed = scrollElement && selectedTranscriptText(scrollElement);
    if (seed) {
      cancelStep();
      setQueryState(seed);
      setDebouncedQuery(seed);
      settledQueryRef.current = null;
    }
    if (!open) {
      const focused = document.activeElement;
      returnFocusRef.current = focused instanceof HTMLElement ? focused : null;
      setOpen(true);
    }
    setFocusRequest((current) => current + 1);
  }, [cancelStep, open, scrollRef]);

  const close = useCallback(() => {
    setOpen(false);
    setSelection(null);
    cancelStep();
    settledQueryRef.current = null;
    const target = returnFocusRef.current;
    returnFocusRef.current = null;
    if (target?.isConnected) target.focus();
  }, [cancelStep]);

  useLayoutEffect(() => {
    if (!open) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [focusRequest, open]);

  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(FIND_ELSEWHERE)) return;
      const mod = event.metaKey || event.ctrlKey;
      const key = event.key.toLowerCase();
      if (mod && !event.altKey && !event.shiftKey && key === "f") {
        event.preventDefault();
        openFind();
      } else if (open && mod && !event.altKey && key === "g") {
        event.preventDefault();
        if (event.shiftKey) previous();
        else next();
      } else if (
        open &&
        event.key === "Escape" &&
        !event.defaultPrevented &&
        !event.isComposing &&
        event.keyCode !== 229
      ) {
        event.preventDefault();
        close();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [close, next, open, openFind, previous]);

  const rowsRef = useRef<readonly AgentFindRow[]>(rows);
  const activeMatchRef = useRef(activeMatch);
  const renderedCountsRef = useRef(renderedCounts);
  useLayoutEffect(() => {
    rowsRef.current = rows;
    activeMatchRef.current = activeMatch;
    renderedCountsRef.current = renderedCounts;
  });

  // Paint mounted matches, and record each mounted row's rendered count.
  // Rows are rescanned only when their own content changes.
  useEffect(() => {
    const scrollElement = scrollRef.current;
    if (!scrollElement || !searchQuery) return;
    const highlights = supportsHighlights();
    const cache = new Map<Element, Range[]>();
    const paint = () => {
      const active = activeMatchRef.current;
      const byKey = new Map(rowsRef.current.map((row) => [row.key, row]));
      const all = highlights ? new Highlight() : null;
      const current = highlights ? new Highlight() : null;
      let counts: Map<string, RenderedCount> | null = null;
      for (const element of scrollElement.querySelectorAll<HTMLElement>(
        `[${AGENT_FIND_ROW_ATTRIBUTE}]`,
      )) {
        const key = element.getAttribute(AGENT_FIND_ROW_ATTRIBUTE) ?? "";
        const row = byKey.get(key);
        // A row closing behind a fold is still mounted, but no longer shown.
        if (!row || element.closest("[inert]")) continue;
        let ranges = cache.get(element);
        if (!ranges) {
          ranges = collectChatFindRanges(element, searchQuery);
          cache.set(element, ranges);
        }
        const known = renderedCountsRef.current.get(key);
        if (
          known?.text !== row.text ||
          known.query !== searchQuery ||
          known.count !== ranges.length
        ) {
          counts ??= new Map(renderedCountsRef.current);
          counts.set(key, {
            text: row.text,
            query: searchQuery,
            count: ranges.length,
          });
        }
        ranges.forEach((range, occurrence) => {
          const isActive = active?.key === key && active.occurrence === occurrence;
          (isActive ? current : all)?.add(range);
        });
      }
      for (const element of cache.keys()) {
        if (!element.isConnected) cache.delete(element);
      }
      if (counts) {
        renderedCountsRef.current = counts;
        setRenderedCounts(counts);
      }
      if (all && current) {
        CSS.highlights.set(CHAT_FIND_HIGHLIGHT, all);
        CSS.highlights.set(CHAT_FIND_ACTIVE_HIGHLIGHT, current);
      }
    };
    let frame: number | null = null;
    const observer = new MutationObserver((records) => {
      for (const record of records) {
        const target =
          record.target instanceof Element
            ? record.target
            : record.target.parentElement;
        const element = target?.closest(`[${AGENT_FIND_ROW_ATTRIBUTE}]`);
        if (element) cache.delete(element);
      }
      if (frame !== null) return;
      frame = requestAnimationFrame(() => {
        frame = null;
        paint();
      });
    });
    observer.observe(scrollElement, {
      childList: true,
      subtree: true,
      characterData: true,
      // A turn fold opens and closes by toggling `inert` on its rows.
      attributes: true,
      attributeFilter: ["inert"],
    });
    paint();
    return () => {
      observer.disconnect();
      if (frame !== null) cancelAnimationFrame(frame);
      if (highlights) {
        CSS.highlights.delete(CHAT_FIND_HIGHLIGHT);
        CSS.highlights.delete(CHAT_FIND_ACTIVE_HIGHLIGHT);
      }
    };
  }, [activeMatch?.key, activeMatch?.occurrence, scrollRef, searchQuery]);

  // Bring the selected match into view once its row renders, which can wait
  // on a fold opening, then center the exact text. Reader scroll input cancels.
  useEffect(() => {
    const scrollElement = scrollRef.current;
    if (!navigation || !scrollElement) return;
    let frame = 0;
    let cancelled = false;
    const startedAt = performance.now();
    let movedAt = startedAt;
    // Where the match sits once in view; later layout shifts are undone.
    let pinnedTop: number | null = null;
    const cancel = () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
    const onKey = (event: KeyboardEvent) => {
      if (CHAT_FIND_SCROLL_KEYS.has(event.key) && !isTextEntry(event.target)) {
        cancel();
      }
    };
    scrollElement.addEventListener("wheel", cancel, { passive: true });
    scrollElement.addEventListener("touchmove", cancel, { passive: true });
    scrollElement.addEventListener("pointerdown", cancel);
    window.addEventListener("keydown", onKey);
    const reveal = () => {
      const match = activeMatchRef.current;
      if (cancelled || !match) return;
      const now = performance.now();
      const row = findRow(scrollElement, match.key);
      const range =
        row && collectChatFindRanges(row, searchQuery)[match.occurrence];
      if (row && range) {
        revealHorizontally(range, row);
        const delta =
          pinnedTop === null
            ? verticalRevealDelta(range, scrollElement)
            : range.getBoundingClientRect().top - pinnedTop;
        const before = scrollElement.scrollTop;
        if (Math.abs(delta) >= 1) scrollElement.scrollTop += delta;
        const moved = Math.abs(scrollElement.scrollTop - before) >= 1;
        if (moved) movedAt = now;
        // At either end of the transcript the match may sit as close as it
        // can get, so a scroll that cannot move also pins it.
        if (pinnedTop === null && !moved) {
          pinnedTop = range.getBoundingClientRect().top;
        }
        if (pinnedTop !== null && now - movedAt >= CHAT_FIND_REVEAL_SETTLE_MS) {
          return;
        }
      } else {
        movedAt = now;
      }
      if (now - startedAt < CHAT_FIND_REVEAL_MAX_MS) {
        frame = requestAnimationFrame(reveal);
      }
    };
    reveal();
    return () => {
      cancel();
      scrollElement.removeEventListener("wheel", cancel);
      scrollElement.removeEventListener("touchmove", cancel);
      scrollElement.removeEventListener("pointerdown", cancel);
      window.removeEventListener("keydown", onKey);
    };
    // Only a navigation scrolls; content updates must not move the view.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [navigation]);

  const retrySearch = search.refetch;
  const notice = useMemo(() => {
    if (!open || !searchQuery) return undefined;
    if (stepping === "failed") {
      return {
        title: t("chat.find.incompleteHistoryTitle"),
        onRetry: retryStep,
      };
    }
    if (!anchor) return undefined;
    if (search.isError) {
      return {
        title: t("agents.find.olderSearchFailed"),
        onRetry: () => void retrySearch(),
      };
    }
    if (search.data === null) return { title: t("agents.find.olderNotSearched") };
    if (search.data?.truncated) return { title: t("agents.find.olderTruncated") };
    return undefined;
  }, [anchor, open, retrySearch, retryStep, search.data, search.isError, searchQuery, stepping, t]);

  return {
    open,
    query,
    setQuery,
    inputRef,
    total: unloadedTotal + matches.length,
    activeIndex: localIndex === -1 ? -1 : unloadedTotal + localIndex,
    /** The row holding the selected match, which must stay unfolded. */
    activeKey: open ? activeMatch?.key : undefined,
    /** Which move selected that match, so its row can show it again. */
    activeMove: navigation,
    pending: open && (query.trim() !== searchQuery || stepping === "loading"),
    counting: Boolean(searchQuery) && !olderSettled,
    notice,
    next,
    previous,
    close,
  };
}
