"use client";

import { useEffect, useId, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  BLOB_VIEW_BOX,
  SETTLED_THINKING_STAR,
  blobFrame,
  decodeText,
  thinkingStarAt,
  thinkingVerbAt,
  type BlobMotion,
} from "@overtchat/shared/thinking-style";
import { cn } from "@/lib/utils";
import { useReducedMotion } from "@/lib/useReducedMotion";

/**
 * Building blocks of the thinking styles. Each one keeps its own clock, so
 * only the glyph or label redraws on a frame, never the turn around it.
 */

/**
 * Milliseconds since `since`, refreshed every `intervalMs` while `running`.
 * Stops at its last value when `running` turns false.
 */
function useClock(since: number, intervalMs: number, running: boolean): number {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    if (!running) return;
    const timer = window.setInterval(() => setNow(Date.now()), intervalMs);
    return () => window.clearInterval(timer);
  }, [intervalMs, running]);
  return Math.max(0, now - since);
}

/** The star in front of the wordplay verbs; it grows and shrinks while live. */
export function ThinkingStar({ active }: { active: boolean }) {
  const reduceMotion = useReducedMotion();
  const [startedAt] = useState(Date.now);
  const live = active && !reduceMotion;
  const elapsed = useClock(startedAt, 125, live);
  return (
    <span
      aria-hidden="true"
      data-thinking-star=""
      className="flex size-4 shrink-0 items-center justify-center text-sm leading-none text-ring"
    >
      {live ? thinkingStarAt(elapsed) : SETTLED_THINKING_STAR}
    </span>
  );
}

/** A verb that takes turns with the next every couple of seconds. */
export function ThinkingVerb({ seed, className }: { seed: number; className?: string }) {
  const { t } = useTranslation();
  const [startedAt] = useState(Date.now);
  const elapsed = useClock(startedAt, 250, true);
  const verb = thinkingVerbAt(elapsed, seed);
  return (
    <span
      key={verb}
      data-thinking-verb={verb}
      className={cn("min-w-0 truncate motion-safe:animate-in motion-safe:fade-in-0", className)}
    >
      {t(`chat.activity.verbs.${verb}.active`)}
    </span>
  );
}

/** A soft shape in the accent colour that keeps changing form. */
export function ThinkingBlob({ motion }: { motion: BlobMotion }) {
  const reduceMotion = useReducedMotion();
  const [startedAt] = useState(Date.now);
  const gradient = useId();
  const elapsed = useClock(startedAt, 33, !reduceMotion);
  const frame = blobFrame(reduceMotion ? 0 : elapsed / 1000, motion);
  return (
    <svg
      aria-hidden="true"
      data-thinking-blob=""
      viewBox={BLOB_VIEW_BOX}
      className="size-4 shrink-0 overflow-visible"
    >
      <defs>
        <radialGradient id={gradient} cx="35%" cy="30%" r="90%">
          <stop offset="0" stopColor="var(--ring)" stopOpacity={0.55} />
          <stop offset="1" stopColor="var(--ring)" />
        </radialGradient>
      </defs>
      <g transform={`rotate(${frame.rotate}) scale(${frame.scale})`}>
        <path d={frame.path} fill={`url(#${gradient})`} />
      </g>
    </svg>
  );
}

/**
 * A live label as random characters that lock into place, from the left. It
 * starts over whenever the text changes, and a character flickers now and
 * then while the run goes on.
 */
export function DecodedLabel({ text, className }: { text: string; className?: string }) {
  return <Decoding key={text} text={text} className={className} />;
}

function Decoding({ text, className }: { text: string; className?: string }) {
  const reduceMotion = useReducedMotion();
  const [since] = useState(Date.now);
  const elapsed = useClock(since, 45, !reduceMotion);
  const runs = reduceMotion ? [{ text, scrambled: false }] : decodeText(text, elapsed);
  return (
    <span className={cn("min-w-0 truncate font-mono text-[0.95em]", className)}>
      <span className="sr-only">{text}</span>
      <span aria-hidden="true" data-thinking-decoded="">
        {runs.map((run, index) =>
          run.scrambled ? (
            <span key={index} className="text-ring">
              {run.text}
            </span>
          ) : (
            run.text
          ),
        )}
      </span>
    </span>
  );
}
