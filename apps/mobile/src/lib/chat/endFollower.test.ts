import { describe, expect, it, vi } from "vitest";
import { createEndFollower } from "./endFollower";

const VIEWPORT = 600;

/** A list laid out with its content ending at the bottom of the viewport. */
function atEndOf(content: number) {
  const scrollToEnd = vi.fn();
  const onChange = vi.fn();
  const follower = createEndFollower();
  follower.attach({ scrollToEnd, onChange });
  follower.viewportResized(VIEWPORT);
  follower.scrolled({ content, viewport: VIEWPORT, offset: content - VIEWPORT });
  scrollToEnd.mockClear();
  return { follower, scrollToEnd, onChange };
}

/** The reader drags the list to an offset and lets go. */
function dragTo(
  follower: ReturnType<typeof createEndFollower>,
  content: number,
  offset: number,
) {
  follower.touched();
  follower.dragBegan();
  follower.scrolled({ content, viewport: VIEWPORT, offset });
  follower.dragEnded();
}

describe("following the end of a chat", () => {
  it("goes to the end when a reply in flight grows", () => {
    const { follower, scrollToEnd } = atEndOf(1000);
    follower.chatChanged(true);
    follower.contentResized(1024);
    expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("goes to the end however much arrived at once", () => {
    const { follower, scrollToEnd, onChange } = atEndOf(1000);
    follower.chatChanged(true);
    follower.contentResized(5000);
    expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("goes to the end when a finished chat's messages are replaced", () => {
    const { follower, scrollToEnd } = atEndOf(1000);
    follower.chatChanged(false);
    follower.contentResized(2400);
    expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("keeps the end in view when the viewport shrinks for the keyboard", () => {
    const { follower, scrollToEnd } = atEndOf(1000);
    follower.viewportResized(300);
    expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("ignores scroll events the list causes by moving itself", () => {
    const { follower, scrollToEnd, onChange } = atEndOf(1000);
    follower.chatChanged(true);
    follower.contentResized(1400);
    // The event for the old position arrives before the list has moved.
    follower.scrolled({ content: 1400, viewport: VIEWPORT, offset: 400 });
    expect(follower.following()).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
    follower.contentResized(1500);
    expect(scrollToEnd).toHaveBeenCalledTimes(2);
  });
});

describe("a reader who scrolls away", () => {
  it("stops the list following, and growth leaves it where it is", () => {
    const { follower, scrollToEnd, onChange } = atEndOf(1000);
    follower.chatChanged(true);
    dragTo(follower, 1000, 100);
    expect(onChange).toHaveBeenLastCalledWith(false);
    follower.chatChanged(true);
    follower.contentResized(1400);
    expect(scrollToEnd).not.toHaveBeenCalled();
  });

  it("is not pulled back by growth during the drag", () => {
    const { follower, scrollToEnd } = atEndOf(1000);
    follower.chatChanged(true);
    follower.dragBegan();
    follower.contentResized(1400);
    expect(scrollToEnd).not.toHaveBeenCalled();
    follower.scrolled({ content: 1400, viewport: VIEWPORT, offset: 380 });
    follower.dragEnded();
    expect(follower.following()).toBe(false);
  });

  it("keeps following after a drag that ends at the end", () => {
    const { follower, onChange } = atEndOf(1000);
    dragTo(follower, 1000, 380);
    expect(follower.following()).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("is judged where the list comes to rest after a fling", () => {
    const { follower, scrollToEnd } = atEndOf(1000);
    follower.chatChanged(true);
    follower.touched();
    follower.dragBegan();
    follower.scrolled({ content: 1000, viewport: VIEWPORT, offset: 390 });
    follower.dragEnded();
    follower.coastBegan();
    expect(follower.following()).toBe(true);
    // Growth while the list coasts does not pull it back.
    follower.contentResized(1100);
    expect(scrollToEnd).not.toHaveBeenCalled();
    follower.scrolled({ content: 1100, viewport: VIEWPORT, offset: 100 });
    follower.coastEnded();
    expect(follower.following()).toBe(false);
  });

  it("stops a fling where a finger comes down on it", () => {
    const { follower, scrollToEnd } = atEndOf(1000);
    follower.chatChanged(true);
    follower.touched();
    follower.dragBegan();
    follower.scrolled({ content: 1000, viewport: VIEWPORT, offset: 300 });
    follower.dragEnded();
    follower.coastBegan();
    follower.scrolled({ content: 1000, viewport: VIEWPORT, offset: 390 });
    // No end of the fling is reported when a touch stops it.
    follower.touched();
    expect(follower.following()).toBe(true);
    follower.contentResized(1100);
    expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("follows again once they return to the end", () => {
    const { follower, scrollToEnd, onChange } = atEndOf(1000);
    dragTo(follower, 1000, 100);
    dragTo(follower, 1000, 400);
    expect(onChange).toHaveBeenLastCalledWith(true);
    follower.chatChanged(true);
    follower.contentResized(1100);
    expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("follows again when they send, or use the button", () => {
    const { follower, scrollToEnd, onChange } = atEndOf(1000);
    dragTo(follower, 1000, 100);
    follower.follow(true);
    expect(onChange).toHaveBeenLastCalledWith(true);
    expect(scrollToEnd).toHaveBeenLastCalledWith(true);
    follower.chatChanged(true);
    follower.contentResized(1100);
    expect(scrollToEnd).toHaveBeenLastCalledWith(false);
  });

  it("follows from the button even while a fling is still coasting", () => {
    const { follower, scrollToEnd, onChange } = atEndOf(1000);
    follower.chatChanged(true);
    follower.touched();
    follower.dragBegan();
    follower.scrolled({ content: 1000, viewport: VIEWPORT, offset: 200 });
    follower.dragEnded();
    follower.coastBegan();
    follower.scrolled({ content: 1000, viewport: VIEWPORT, offset: 100 });
    follower.follow(true);
    // The move to the end reports its own scroll events and, on Android, a
    // fling of its own. Neither is the reader's.
    follower.coastBegan();
    follower.scrolled({ content: 1000, viewport: VIEWPORT, offset: 250 });
    follower.contentResized(1100);
    follower.scrolled({ content: 1100, viewport: VIEWPORT, offset: 500 });
    follower.coastEnded();
    expect(follower.following()).toBe(true);
    expect(onChange.mock.calls.map(([next]) => next)).toEqual([false, true]);
    expect(scrollToEnd.mock.calls).toEqual([[true], [false]]);
  });

  it("is not held by a drag whose end was never reported", () => {
    const { follower, scrollToEnd } = atEndOf(1000);
    follower.chatChanged(true);
    follower.touched();
    follower.dragBegan();
    follower.scrolled({ content: 1000, viewport: VIEWPORT, offset: 100 });
    // The next touch, on the button, finds the list where the drag left it.
    follower.touched();
    follower.follow(true);
    follower.contentResized(1100);
    expect(scrollToEnd.mock.calls).toEqual([[true], [false]]);
  });

  it("stops following when the platform scrolls the list to its top", () => {
    const { follower, scrollToEnd, onChange } = atEndOf(1000);
    follower.wentToTop();
    expect(onChange).toHaveBeenLastCalledWith(false);
    follower.chatChanged(true);
    follower.contentResized(1400);
    expect(scrollToEnd).not.toHaveBeenCalled();
  });

  it("follows again when the content shrinks back to the end", () => {
    const { follower, onChange } = atEndOf(1000);
    dragTo(follower, 1000, 300);
    expect(follower.following()).toBe(false);
    follower.contentResized(920);
    expect(onChange).toHaveBeenLastCalledWith(true);
  });
});

describe("content the reader opened in a finished chat", () => {
  it("is left where it is, and the list stops following", () => {
    const { follower, scrollToEnd, onChange } = atEndOf(1000);
    follower.chatChanged(false);
    follower.touched();
    follower.contentResized(1400);
    expect(scrollToEnd).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenLastCalledWith(false);
  });

  it("keeps the list following when it stays within reach of the end", () => {
    const { follower, scrollToEnd, onChange } = atEndOf(1000);
    follower.chatChanged(false);
    follower.touched();
    follower.contentResized(1020);
    expect(scrollToEnd).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("is followed while a reply is in flight", () => {
    const { follower, scrollToEnd } = atEndOf(1000);
    follower.chatChanged(true);
    follower.touched();
    follower.contentResized(1400);
    expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith(false);
  });

  it("gives way to the next change to the chat", () => {
    const { follower, scrollToEnd } = atEndOf(1000);
    follower.touched();
    follower.chatChanged(false);
    follower.contentResized(1400);
    expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith(false);
  });
});

describe("before the list is laid out", () => {
  it("moves nothing once the list is disconnected", () => {
    const { follower, scrollToEnd, onChange } = atEndOf(1000);
    const detach = follower.attach({ scrollToEnd, onChange });
    detach();
    follower.chatChanged(true);
    follower.contentResized(1400);
    follower.wentToTop();
    expect(scrollToEnd).not.toHaveBeenCalled();
    expect(onChange).not.toHaveBeenCalled();
  });

  it("follows from the start", () => {
    const scrollToEnd = vi.fn();
    const onChange = vi.fn();
    const follower = createEndFollower();
    follower.attach({ scrollToEnd, onChange });
    follower.contentResized(2000);
    expect(scrollToEnd).toHaveBeenCalledExactlyOnceWith(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("does not take an unknown position for one away from the end", () => {
    const scrollToEnd = vi.fn();
    const onChange = vi.fn();
    const follower = createEndFollower();
    follower.attach({ scrollToEnd, onChange });
    follower.touched();
    follower.contentResized(2000);
    expect(follower.following()).toBe(true);
    expect(onChange).not.toHaveBeenCalled();
  });
});
