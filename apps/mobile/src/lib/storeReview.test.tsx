import React, { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { parseHTML } from "linkedom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  storage: new Map<string, string>(),
  locked: false,
  appState: { currentState: "active" },
  expoConfig: { version: "1.34.0" },
  installedAt: vi.fn(),
  isAvailable: vi.fn(async () => true),
  requestReview: vi.fn(async () => {}),
}));
vi.mock("react-native", () => ({
  AppState: mocks.appState,
  Platform: { OS: "ios" },
}));
vi.mock("expo-application", () => ({ getInstallationTimeAsync: mocks.installedAt }));
vi.mock("expo-constants", () => ({ default: { expoConfig: mocks.expoConfig } }));
vi.mock("expo-secure-store", () => ({
  getItem: (key: string) => mocks.storage.get(key) ?? null,
  setItem: (key: string, value: string) => {
    if (mocks.locked) throw new Error("User interaction is not allowed.");
    mocks.storage.set(key, value);
  },
}));
vi.mock("expo-store-review", () => ({
  isAvailableAsync: mocks.isAvailable,
  requestReview: mocks.requestReview,
}));

import {
  isReviewDue,
  recordAgentTurn,
  recordReply,
  requestReviewIfDue,
  useStoreReviewPrompt,
  type ReviewHistory,
} from "./storeReview";

const DAY = 24 * 60 * 60 * 1000;
const START = new Date(2027, 0, 4, 12).getTime();

/** Replies on days 0, 3 and 7, ten in all: the least that is asked about. */
function useForAWeek() {
  for (const [day, replies] of [[0, 4], [3, 3], [7, 3]] as const) {
    vi.setSystemTime(START + day * DAY);
    for (let i = 0; i < replies; i += 1) recordReply(true);
  }
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(START);
  mocks.storage.clear();
  mocks.locked = false;
  mocks.appState.currentState = "active";
  mocks.expoConfig.version = "1.34.0";
  mocks.installedAt.mockReset().mockResolvedValue(new Date(START));
  mocks.isAvailable.mockReset().mockResolvedValue(true);
  mocks.requestReview.mockReset().mockResolvedValue(undefined);
});
afterEach(() => vi.useRealTimers());

describe("isReviewDue", () => {
  const ready: ReviewHistory = { replies: 10, activeDays: 3 };
  const lastWeek = START - 7 * DAY;

  it.each<[string, Partial<ReviewHistory>, boolean]>([
    ["enough use", {}, true],
    ["too few replies", { replies: 9 }, false],
    ["too few days of use", { activeDays: 2 }, false],
    ["a reply failed today", { failedAt: START - DAY + 1 }, false],
    ["a reply failed yesterday", { failedAt: START - DAY }, true],
    ["asked recently", { askedAt: START - 120 * DAY + 1, askedVersion: "1.33.0" }, false],
    ["asked long ago", { askedAt: START - 120 * DAY, askedVersion: "1.33.0" }, true],
    ["asked about this version", { askedAt: START - 400 * DAY, askedVersion: "1.34.0" }, false],
  ])("%s", (_name, change, due) => {
    expect(isReviewDue({ ...ready, ...change }, lastWeek, "1.34.0", START)).toBe(due);
  });

  it("waits a week after installing", () => {
    expect(isReviewDue(ready, lastWeek + 1, "1.34.0", START)).toBe(false);
  });
});

describe("requestReviewIfDue", () => {
  it("asks once after enough use, and again only much later in a newer version", async () => {
    recordReply(true);
    await requestReviewIfDue();
    expect(mocks.requestReview).not.toHaveBeenCalled();

    mocks.storage.clear();
    useForAWeek();
    await requestReviewIfDue();
    await requestReviewIfDue();
    expect(mocks.requestReview).toHaveBeenCalledTimes(1);

    vi.setSystemTime(START + 200 * DAY);
    await requestReviewIfDue();
    expect(mocks.requestReview).toHaveBeenCalledTimes(1);
    mocks.expoConfig.version = "1.40.0";
    await requestReviewIfDue();
    expect(mocks.requestReview).toHaveBeenCalledTimes(2);
  });

  it("asks someone who had the app long before this was counted after three days", async () => {
    mocks.installedAt.mockResolvedValue(new Date(START - 200 * DAY));
    for (let i = 0; i < 9; i += 1) recordReply(true);
    vi.setSystemTime(START + DAY);
    recordReply(true);
    await requestReviewIfDue();
    expect(mocks.requestReview).not.toHaveBeenCalled();
    vi.setSystemTime(START + 2 * DAY);
    recordReply(true);
    await requestReviewIfDue();
    expect(mocks.requestReview).toHaveBeenCalledTimes(1);
  });

  it("does not ask when the install date is unknown", async () => {
    useForAWeek();
    mocks.installedAt.mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("unreadable"));
    await requestReviewIfDue();
    await requestReviewIfDue();
    expect(mocks.requestReview).not.toHaveBeenCalled();
  });

  it("does not use up the ask where the system has no prompt", async () => {
    useForAWeek();
    mocks.isAvailable.mockResolvedValueOnce(false);
    await requestReviewIfDue();
    expect(mocks.requestReview).not.toHaveBeenCalled();
    await requestReviewIfDue();
    expect(mocks.requestReview).toHaveBeenCalledTimes(1);
  });

  it("does not try again at once when the system refuses", async () => {
    useForAWeek();
    mocks.requestReview.mockRejectedValueOnce(new Error("no Play account"));
    await expect(requestReviewIfDue()).resolves.toBeUndefined();
    await requestReviewIfDue();
    expect(mocks.requestReview).toHaveBeenCalledTimes(1);
  });

  it("holds off after a failed reply", async () => {
    useForAWeek();
    recordReply(false);
    await requestReviewIfDue();
    expect(mocks.requestReview).not.toHaveBeenCalled();
  });

  it("neither throws nor asks when storage is unusable", async () => {
    useForAWeek();
    mocks.locked = true;
    expect(() => recordReply(true)).not.toThrow();
    // Asking without being able to remember it would ask after every reply.
    await requestReviewIfDue();
    mocks.storage.set("overtchat.storeReview", "{");
    expect(() => recordReply(true)).not.toThrow();
    await requestReviewIfDue();
    expect(mocks.requestReview).not.toHaveBeenCalled();
  });
});

describe("recordAgentTurn", () => {
  const turn = (day: number, outcome: "completed" | "failed" | "stopped" = "completed") => ({
    outcome,
    startedAt: null,
    endedAt: START + day * DAY,
  });

  it("asks someone who only uses agents", async () => {
    for (const day of [0, 0.1, 0.2, 0.3, 3, 3.1, 3.2, 7, 7.1, 7.2]) {
      expect(recordAgentTurn(turn(day))).toBe(true);
    }
    vi.setSystemTime(START + 7.2 * DAY);
    await requestReviewIfDue();
    expect(mocks.requestReview).toHaveBeenCalledTimes(1);
  });

  it("counts a turn once however often its session is opened", async () => {
    useForAWeek();
    mocks.storage.clear();
    for (let i = 0; i < 20; i += 1) recordAgentTurn(turn(i % 3));
    vi.setSystemTime(START + 30 * DAY);
    await requestReviewIfDue();
    expect(mocks.requestReview).not.toHaveBeenCalled();
    expect(JSON.parse(mocks.storage.get("overtchat.storeReview")!)).toMatchObject({ replies: 3 });
  });

  it("does not count a stopped turn, and holds off after a failed one", async () => {
    useForAWeek();
    expect(recordAgentTurn(turn(7, "stopped"))).toBe(false);
    expect(JSON.parse(mocks.storage.get("overtchat.storeReview")!)).toMatchObject({ replies: 10 });
    expect(recordAgentTurn(turn(7.1, "failed"))).toBe(false);
    vi.setSystemTime(START + 7.2 * DAY);
    await requestReviewIfDue();
    expect(mocks.requestReview).not.toHaveBeenCalled();
  });
});

describe("useStoreReviewPrompt", () => {
  let root: Root;
  function Probe({ finishedAt, quiet }: { finishedAt: number; quiet: boolean }) {
    useStoreReviewPrompt(finishedAt, quiet);
    return null;
  }
  const draw = (finishedAt: number, quiet: boolean) =>
    act(() => root.render(<Probe finishedAt={finishedAt} quiet={quiet} />));
  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  beforeEach(() => {
    const { document, window } = parseHTML("<!doctype html><html><body><div id='root'></div></body></html>");
    Object.assign(globalThis, { document, window, IS_REACT_ACT_ENVIRONMENT: true });
    root = createRoot(document.getElementById("root") as unknown as HTMLElement);
    useForAWeek();
  });
  afterEach(() => act(() => root.unmount()));

  it("asks shortly after a reply finishes, not on opening a chat", async () => {
    draw(0, true);
    await wait(10_000);
    expect(mocks.requestReview).not.toHaveBeenCalled();
    draw(1, true);
    await wait(1_999);
    expect(mocks.requestReview).not.toHaveBeenCalled();
    await wait(1);
    expect(mocks.requestReview).toHaveBeenCalledTimes(1);
  });

  it("lets the moment go when the person has moved on", async () => {
    draw(1, true);
    draw(1, false);
    await wait(2_000);
    draw(1, true);
    await wait(10_000);
    expect(mocks.requestReview).not.toHaveBeenCalled();

    mocks.appState.currentState = "background";
    draw(2, true);
    await wait(2_000);
    mocks.appState.currentState = "active";
    await wait(10_000);
    expect(mocks.requestReview).not.toHaveBeenCalled();

    draw(3, true);
    await wait(2_000);
    expect(mocks.requestReview).toHaveBeenCalledTimes(1);
  });

  it("does not ask once the chat is closed", async () => {
    draw(1, true);
    act(() => root.render(null));
    await wait(10_000);
    expect(mocks.requestReview).not.toHaveBeenCalled();
  });
});
