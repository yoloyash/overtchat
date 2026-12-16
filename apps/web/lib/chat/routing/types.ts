import type { RoutingTier } from "@overtchat/shared";

/**
 * What the router is allowed to look at.
 *
 * The facts are deliberately small: the text of the message being answered,
 * the message before it for follow-ups, whether attachments came with it, and
 * whether tools are available this turn. Anything a person chose by hand —
 * a message-level hint aside — stays out of the classifier's view.
 */
export interface RoutingFacts {
  /** The message being answered, with any tier hint already removed. */
  text: string;
  /** The user message before it, when one exists and the turn continues it. */
  previousText: string | null;
  images: number;
  files: number;
  toolsAvailable: boolean;
  continuation: boolean;
  historyMessages: number;
  /** A rough input-token estimate, used only to rule out small contexts. */
  estimatedInputTokens: number;
}

export interface Classification {
  tier: RoutingTier;
  confidence: number;
  reason: string;
}

/** Injected so tests can classify without a model. */
export type ClassifyRequest = (input: {
  facts: RoutingFacts;
  signal: AbortSignal;
}) => Promise<Classification | null>;
