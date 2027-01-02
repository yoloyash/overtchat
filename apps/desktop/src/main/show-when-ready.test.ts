import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { showWhenReady, type HiddenWindow } from "./show-when-ready";

function hiddenWindow() {
  const events = new EventEmitter();
  const pageEvents = new EventEmitter();
  const state = { shows: 0, destroyed: false };
  const win: HiddenWindow = {
    once: (event, listener) => events.once(event, listener),
    webContents: { once: (event, listener) => pageEvents.once(event, listener) },
    isDestroyed: () => state.destroyed,
    show: () => { state.shows += 1; },
  };
  return {
    win,
    state,
    firstFrame: () => events.emit("ready-to-show"),
    pageLoaded: () => pageEvents.emit("did-finish-load"),
  };
}

test("shows the window on its first frame", () => {
  const { win, state, firstFrame, pageLoaded } = hiddenWindow();
  showWhenReady(win, "darwin");
  pageLoaded();
  assert.equal(state.shows, 0);
  firstFrame();
  assert.equal(state.shows, 1);
});

test("on Linux a loaded page shows the window without a first frame", () => {
  const { win, state, firstFrame, pageLoaded } = hiddenWindow();
  showWhenReady(win, "linux");
  pageLoaded();
  assert.equal(state.shows, 1);
  // The frame arriving afterwards must not bring back a window the person minimized.
  firstFrame();
  assert.equal(state.shows, 1);
});

test("on Linux the first frame still shows the window when it comes first", () => {
  const { win, state, firstFrame, pageLoaded } = hiddenWindow();
  showWhenReady(win, "linux");
  firstFrame();
  pageLoaded();
  assert.equal(state.shows, 1);
});

test("leaves a window alone that closed before it was ready", () => {
  const { win, state, firstFrame, pageLoaded } = hiddenWindow();
  showWhenReady(win, "linux");
  state.destroyed = true;
  pageLoaded();
  firstFrame();
  assert.equal(state.shows, 0);
});
