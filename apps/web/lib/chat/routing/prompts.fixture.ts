import type { RoutingTier } from "@overtchat/shared";

/**
 * Forty prompts, each with the tier a person would pick by hand and the tier
 * the offline heuristic must reach when no model answer arrives in time.
 *
 * `tier` is the ground truth for the decision model: it is what the classifier
 * is measured against. `heuristicTier` is what the fallback path must produce,
 * and it is looser, because the heuristic only sees words — it lifts a message
 * to hard on real signals and leaves everything else at medium.
 */
export interface RoutingPrompt {
  text: string;
  tier: RoutingTier;
  heuristicTier: RoutingTier;
  toolsAvailable?: boolean;
  files?: number;
  continuation?: boolean;
}

export const ROUTING_PROMPTS: readonly RoutingPrompt[] = [
  {
    text: "hi",
    tier: "easy",
    heuristicTier: "easy",
  },
  {
    text: "thanks!",
    tier: "easy",
    heuristicTier: "easy",
  },
  {
    text: "good morning",
    tier: "easy",
    heuristicTier: "easy",
  },
  {
    text: "what's up",
    tier: "easy",
    heuristicTier: "easy",
  },
  {
    text: "hey, are you there?",
    tier: "easy",
    heuristicTier: "easy",
  },
  {
    text: "Hola, buenos días",
    tier: "easy",
    heuristicTier: "medium",
  },
  {
    text: "Translate “good night” into German",
    tier: "easy",
    heuristicTier: "easy",
  },
  {
    text: "Rename this file to notes.md",
    tier: "easy",
    heuristicTier: "medium",
    files: 1,
  },
  {
    text: "What's 15% of 240?",
    tier: "easy",
    heuristicTier: "medium",
  },
  {
    text: "Summarise this email in one line",
    tier: "easy",
    heuristicTier: "medium",
    files: 1,
  },
  {
    text: "What day is it today?",
    tier: "easy",
    heuristicTier: "medium",
  },
  {
    text: "Give me a short definition of entropy",
    tier: "medium",
    heuristicTier: "medium",
  },
  {
    text: "Write a haiku about the sea",
    tier: "medium",
    heuristicTier: "medium",
  },
  {
    text: "Draft a polite reply declining the meeting",
    tier: "medium",
    heuristicTier: "medium",
  },
  {
    text: "What are the main differences between HTTP/1.1 and HTTP/2?",
    tier: "medium",
    heuristicTier: "medium",
  },
  {
    text: "Turn these notes into five bullet points",
    tier: "medium",
    heuristicTier: "medium",
    files: 1,
  },
  {
    text: "Explain what a monad is, briefly",
    tier: "medium",
    heuristicTier: "medium",
  },
  {
    text: "Plan a three-day trip to Lisbon",
    tier: "medium",
    heuristicTier: "medium",
  },
  {
    text: "Write a SQL query that lists users with no orders",
    tier: "medium",
    heuristicTier: "medium",
  },
  {
    text: "Which is faster, a hash map or a sorted array, for lookups?",
    tier: "medium",
    heuristicTier: "medium",
  },
  {
    text: "Help me write a cover letter for a backend role",
    tier: "medium",
    heuristicTier: "medium",
  },
  {
    text: "Search the web for today's exchange rate and convert 50 EUR to GBP",
    tier: "medium",
    heuristicTier: "medium",
    toolsAvailable: true,
  },
  {
    text: "Continue",
    tier: "medium",
    heuristicTier: "medium",
    continuation: true,
  },
  {
    text: "And the second one?",
    tier: "medium",
    heuristicTier: "medium",
    continuation: true,
  },
  {
    text: "Design a schema for a multi-tenant billing system",
    tier: "hard",
    heuristicTier: "hard",
  },
  {
    text: "Refactor this module so the database layer is testable",
    tier: "hard",
    heuristicTier: "hard",
    files: 1,
  },
  {
    text: "Debug why the worker silently drops jobs after a deploy",
    tier: "hard",
    heuristicTier: "hard",
  },
  {
    text: "Prove that this sorting function is stable",
    tier: "hard",
    heuristicTier: "hard",
  },
  {
    text: "Compare Postgres and SQLite for this workload, with trade-offs",
    tier: "hard",
    heuristicTier: "hard",
  },
  {
    text: "Find the root cause of the memory leak in this service",
    tier: "hard",
    heuristicTier: "hard",
    files: 2,
  },
  {
    text: "Walk me through the architecture of a rate limiter, step by step",
    tier: "hard",
    heuristicTier: "hard",
  },
  {
    text: "Migrate the auth flow to the new session model",
    tier: "hard",
    heuristicTier: "hard",
  },
  {
    text: "Analyse this trace and tell me where the latency comes from",
    tier: "hard",
    heuristicTier: "hard",
    files: 1,
  },
  {
    text: "Implement an exponential backoff with jitter and tests",
    tier: "hard",
    heuristicTier: "hard",
  },
  {
    text: "Review this pull request for concurrency bugs",
    tier: "hard",
    heuristicTier: "hard",
    files: 3,
  },
  {
    text: "Optimise this query plan without changing the result",
    tier: "hard",
    heuristicTier: "hard",
    files: 1,
  },
  {
    text: "```ts\nfunction add(a, b) {\n  return a + b;\n}\n```\nWhat does this return for strings?",
    tier: "medium",
    heuristicTier: "hard",
  },
  {
    text: "Summarise these twelve papers and compare their methods",
    tier: "hard",
    heuristicTier: "hard",
    files: 12,
  },
  {
    text: "Write a 2000-word essay on the history of the printing press",
    tier: "medium",
    heuristicTier: "medium",
  },
  {
    text: "Keep going until the test suite is green",
    tier: "hard",
    heuristicTier: "medium",
    toolsAvailable: true,
    continuation: true,
  },
];
