/** How far from the end of the list still counts as being at it. */
export const END_THRESHOLD_PX = 32;

export type EndFollower = ReturnType<typeof createEndFollower>;

/** The list a follower moves, and who it tells. */
export type EndFollowerList = {
  scrollToEnd: (animated: boolean) => void;
  /** Called when the list starts or stops following its end. */
  onChange: (following: boolean) => void;
};

/**
 * Decides when a chat list stays at its end.
 *
 * The list follows its end from the start. A reader who drags away from the
 * end stops it, and returning to the end, sending, or the button that goes
 * there starts it again. While it follows, the list goes to the end each time
 * its content has been laid out at a new height, however much was added at
 * once: a line of a streamed reply, or a whole reply that arrived while the
 * app was in the background.
 *
 * Content that grows because the reader opened something in a finished chat
 * is theirs to read where it is, so that growth is not followed.
 *
 * Only the reader's own scrolling changes whether the list follows: a drag,
 * and the fling that follows one. The list also reports scroll events, and on
 * Android a fling, for moves it makes itself, and those say nothing about
 * what the reader wants.
 */
export function createEndFollower() {
  let list: EndFollowerList | null = null;
  let following = true;
  let dragging = false;
  // The list is still moving from the reader's fling.
  let coasting = false;
  // The reader has just let go, so a fling that begins now is theirs.
  let released = false;
  let replyInFlight = false;
  // The reader has touched the list since the chat last changed.
  let touched = false;
  let content = 0;
  let viewport = 0;
  let offset = 0;

  const atEnd = () => content - viewport - offset <= END_THRESHOLD_PX;
  const held = () => dragging || coasting;
  const set = (next: boolean) => {
    if (next === following) return;
    following = next;
    list?.onChange(next);
  };
  const scrollToEnd = (animated: boolean) => list?.scrollToEnd(animated);
  // Nothing is known about where the list is until it has been laid out.
  const settle = () => {
    if (viewport > 0) set(atEnd());
  };

  return {
    /** Connects the mounted list. Returns the call that disconnects it. */
    attach(next: EndFollowerList) {
      list = next;
      return () => {
        if (list === next) list = null;
      };
    },

    following: () => following,

    /** A send, or the button that returns to the end. */
    follow(animated = false) {
      // This replaces whatever the reader's last gesture was doing.
      dragging = false;
      coasting = false;
      released = false;
      touched = false;
      set(true);
      scrollToEnd(animated);
    },

    /** The messages changed, or a reply started or ended. */
    chatChanged(inFlight: boolean) {
      replyInFlight = inFlight;
      touched = false;
    },

    /** A finger came down on the list, which stops a fling where it is. */
    touched() {
      touched = true;
      released = false;
      if (!held()) return;
      dragging = false;
      coasting = false;
      settle();
    },

    scrolled(next: { content: number; viewport: number; offset: number }) {
      content = next.content;
      viewport = next.viewport;
      offset = next.offset;
      if (held()) settle();
    },

    dragBegan() {
      dragging = true;
      coasting = false;
      released = false;
    },

    dragEnded() {
      if (!dragging) return;
      dragging = false;
      released = true;
      settle();
    },

    /** The list began to coast. It is the reader's fling only after a drag. */
    coastBegan() {
      coasting = released;
      released = false;
    },

    coastEnded() {
      if (!coasting) return;
      coasting = false;
      settle();
    },

    /** The platform scrolled the list to its top for the reader. */
    wentToTop() {
      set(false);
    },

    contentResized(height: number) {
      content = height;
      // A gesture owns the position; where it ends decides.
      if (held()) return;
      if (following && (replyInFlight || !touched)) scrollToEnd(false);
      else settle();
    },

    viewportResized(height: number) {
      viewport = height;
      if (held()) return;
      if (following) scrollToEnd(false);
      else settle();
    },
  };
}
