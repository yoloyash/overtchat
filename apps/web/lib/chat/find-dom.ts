import { CHAT_FIND_MAX_QUERY_LENGTH } from "@/lib/chat/find";

// What find does to the page, shared by the transcripts that offer it: the
// highlight names styled in globals.css, and how a match is brought into view.

export const CHAT_FIND_HIGHLIGHT = "chat-find";
export const CHAT_FIND_ACTIVE_HIGHLIGHT = "chat-find-active";
// Keeps a revealed match clear of the find bar and the transcript edges.
const REVEAL_MARGIN = 64;
// Rows measured or rendered after a jump (diagrams, highlighted code) resize
// the list and can move the match again, so the match stays pinned in place
// until it has held still this long, or the reader scrolls.
export const CHAT_FIND_REVEAL_SETTLE_MS = 600;
export const CHAT_FIND_REVEAL_MAX_MS = 3_000;
export const CHAT_FIND_SCROLL_KEYS = new Set([
  "ArrowUp",
  "ArrowDown",
  "PageUp",
  "PageDown",
  "Home",
  "End",
  " ",
]);

export function supportsHighlights() {
  return typeof CSS !== "undefined" && "highlights" in CSS;
}

/** Selected transcript text that can seed the query, as in browser find. */
export function selectedTranscriptText(scrollElement: HTMLElement) {
  const selection = window.getSelection();
  if (
    !selection ||
    selection.isCollapsed ||
    !selection.anchorNode ||
    !scrollElement.contains(selection.anchorNode)
  ) {
    return null;
  }
  const text = selection.toString().trim();
  return text &&
    text.length <= CHAT_FIND_MAX_QUERY_LENGTH &&
    !/[\r\n]/.test(text)
    ? text
    : null;
}

export function isTextEntry(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches("input, textarea, select"))
  );
}

/** Scrolls code blocks and tables sideways so the match is not clipped. */
export function revealHorizontally(range: Range, row: HTMLElement) {
  for (
    let element = range.startContainer.parentElement;
    element && element !== row;
    element = element.parentElement
  ) {
    if (element.scrollWidth <= element.clientWidth) continue;
    const overflow = getComputedStyle(element).overflowX;
    if (overflow !== "auto" && overflow !== "scroll") continue;
    const rect = range.getBoundingClientRect();
    const box = element.getBoundingClientRect();
    if (rect.left < box.left + 16) element.scrollLeft += rect.left - box.left - 16;
    else if (rect.right > box.right - 16) {
      element.scrollLeft += rect.right - box.right + 16;
    }
  }
}

/** How far to scroll so the match sits in view, centered if it was outside. */
export function verticalRevealDelta(range: Range, scrollElement: HTMLElement) {
  const rect = range.getBoundingClientRect();
  const box = scrollElement.getBoundingClientRect();
  const margin = Math.min(
    REVEAL_MARGIN,
    Math.max(0, (box.height - rect.height) / 2),
  );
  if (rect.top >= box.top + margin && rect.bottom <= box.bottom - margin) {
    return 0;
  }
  return rect.top + rect.height / 2 - (box.top + box.height / 2);
}

