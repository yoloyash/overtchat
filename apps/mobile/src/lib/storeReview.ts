import { useEffect } from "react";
import { AppState, Platform } from "react-native";
import * as Application from "expo-application";
import Constants from "expo-constants";
import * as SecureStore from "expo-secure-store";
import * as StoreReview from "expo-store-review";
import type { AgentTurnSummary } from "@overtchat/agent-bridge";
import { useStableEvent } from "@/lib/useStableEvent";

/** The app's page in this phone's store, open at the review form on iOS. */
export const STORE_REVIEW_URL =
  Platform.OS === "ios"
    ? "https://apps.apple.com/app/id6812165221?action=write-review"
    : "https://play.google.com/store/apps/details?id=com.overtchat.mobile";

const KEY = "overtchat.storeReview";
const DAY_MS = 24 * 60 * 60 * 1000;
/** Since the app was installed; an update does not start it again. */
const MIN_AGE_MS = 7 * DAY_MS;
const MIN_REPLIES = 10;
const MIN_ACTIVE_DAYS = 3;
/** Apple shows its prompt at most three times in 365 days. */
const REPEAT_MS = 120 * DAY_MS;
/** Someone whose server just failed them is not asked how they like the app. */
const AFTER_FAILURE_MS = DAY_MS;
/** Long enough to see that the reply is complete before anything covers it. */
const SETTLE_MS = 2_000;

/**
 * What decides when to ask. A reply is a chat reply or an agent's turn. It
 * stays on the device.
 */
export type ReviewHistory = {
  replies: number;
  activeDays: number;
  lastActiveDay?: string;
  failedAt?: number;
  /** End of the latest agent turn taken in, so that each counts once. */
  agentTurnEndedAt?: number;
  askedAt?: number;
  askedVersion?: string;
};

function read(): ReviewHistory {
  const saved = JSON.parse(SecureStore.getItem(KEY) ?? "{}");
  return { replies: 0, activeDays: 0, ...saved };
}

function save(history: ReviewHistory) {
  SecureStore.setItem(KEY, JSON.stringify(history));
}

function withReply(
  history: ReviewHistory,
  succeeded: boolean,
  endedAt: number,
): ReviewHistory {
  if (!succeeded) return { ...history, failedAt: endedAt };
  const day = new Date(endedAt).toDateString();
  return {
    ...history,
    replies: history.replies + 1,
    activeDays: history.activeDays + (day === history.lastActiveDay ? 0 : 1),
    lastActiveDay: day,
  };
}

export function isReviewDue(
  history: ReviewHistory,
  installedAt: number,
  version: string | undefined,
  now: number,
): boolean {
  const { failedAt, askedAt, askedVersion } = history;
  if (now - installedAt < MIN_AGE_MS) return false;
  if (history.replies < MIN_REPLIES || history.activeDays < MIN_ACTIVE_DAYS) return false;
  if (failedAt !== undefined && now - failedAt < AFTER_FAILURE_MS) return false;
  if (askedAt === undefined) return true;
  return now - askedAt >= REPEAT_MS && askedVersion !== version;
}

/** Counts a chat reply that ended by itself, not one the person stopped. */
export function recordReply(succeeded: boolean) {
  try {
    save(withReply(read(), succeeded, Date.now()));
  } catch {
    // The keychain is closed while the phone is locked. One reply goes uncounted.
  }
}

/**
 * Counts an agent's turn the first time its result is seen. True when it was
 * new and completed.
 */
export function recordAgentTurn(turn: AgentTurnSummary): boolean {
  try {
    const history = read();
    if (turn.endedAt <= (history.agentTurnEndedAt ?? 0)) return false;
    const seen = { ...history, agentTurnEndedAt: turn.endedAt };
    save(
      turn.outcome === "stopped"
        ? seen
        : withReply(seen, turn.outcome === "completed", turn.endedAt),
    );
    return turn.outcome === "completed";
  } catch {
    return false;
  }
}

/**
 * Asks the system for its rating prompt when one is due. The system decides
 * whether to show it and never says, so asking is what counts.
 */
export async function requestReviewIfDue() {
  try {
    const installedAt = (await Application.getInstallationTimeAsync())?.getTime();
    if (installedAt === undefined) return;
    const history = read();
    const version = Constants.expoConfig?.version;
    const now = Date.now();
    if (!isReviewDue(history, installedAt, version, now)) return;
    // False on TestFlight and on Android without the Play Store.
    if (!(await StoreReview.isAvailableAsync())) return;
    save({ ...history, askedAt: now, askedVersion: version });
    await StoreReview.requestReview();
  } catch {
    // A rating prompt is never worth an error.
  }
}

/**
 * Considers asking for a rating shortly after a reply finishes. `quiet` says
 * whether the person is only looking at it by then; when they are not,
 * the moment is let go and the next reply brings another.
 */
export function useStoreReviewPrompt(replyFinishedAt: number, quiet: boolean) {
  const ask = useStableEvent(() => {
    if (quiet && AppState.currentState === "active") void requestReviewIfDue();
  });
  useEffect(() => {
    if (!replyFinishedAt) return;
    const timer = setTimeout(ask, SETTLE_MS);
    return () => clearTimeout(timer);
  }, [replyFinishedAt, ask]);
}
