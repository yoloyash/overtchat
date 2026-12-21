# Auto model routing

Auto is a model choice, not a switch. A chat is either **manual** — every turn
runs on the model the person picked — or **auto**, in which case the server
resolves a model for each turn from rules and a default.

Auto appears as the synthetic `router` row in the model picker beside real
models. It has no provider connection of its own and can never be called
directly. Because it is a first-class model config row, it can also be selected
as an account or project default, so new chats can start in Auto.

## What a turn does

1. **Reconstruct the branch.** A saved chat reconstructs its persisted messages
   for submit, edit, regenerate, retry, or continue before routing. The router
   scores the same message branch the provider will answer. Compaction is
   housekeeping and never calls the router.
2. **Resolve fresh every turn.** Auto does not cache decisions. Patterns run
   first, matching a case-insensitive regular expression against the latest
   user message or the conversation branch. The last matching pattern wins and
   no scoring call is made.
3. **Score conditions once.** If no pattern matched and conditions exist, the
   configured scoring model receives one prompt containing the truncated branch
   and every condition. Structured outputs or a single JSON decisions-API
   completion is used, at the configured scoring temperature (default 0) with
   the configured seed. The timeout is `decisionTimeoutMs` (default 60000 ms). A timeout, provider failure, or
   unusable reply falls back to the default model with a warning; routing never
   blocks a reply.
4. **First qualifying condition wins.** Scores are clamped to 0–1. The first
   condition, in configured order, whose score is at or equal to its effective
   threshold fires. Later conditions never override it. A condition without its
   own threshold inherits the settings threshold; inclusive equality fires.
   When none qualify, the resolver reports the highest score and returns the
   default.
5. **Check eligibility.** Every pattern/condition target and the default must
   be an enabled shared chat model — never the synthetic router row, an image
   model, or a per-user model. If the turn carries images, tools, or a branch
   too large for a model's context, an ineligible target is skipped and the
   resolver falls back to the eligible default. If nothing usable remains,
   `routeTurn` returns null and the caller runs the turn as a manual chat would.
6. **Answer and record.** The decision travels to the client as a
   `data-routing` part before the first token and is stored on the assistant
   message as `metadata.routing`. The scoring call's spend is recorded as a
   `generation_usage` row with `context = 'routing'` when an assistant message
   is persisted. Temporary chats record no usage.

The chip reads `Auto · Pattern`, `Auto · Condition`, or `Auto · Default`. It
names the rule that fired, and can show the score and rule id.

## Settings

Settings → Models → Routing exposes only the simple controls: Auto on/off,
scoring model, default model, an advanced-model switch with its target model,
and the scoring temperature. Threshold, scoring engine, timeout, truncation,
prompt template, pattern rules, and condition rules stay frozen at their
defaults. Saving normalizes them to defaults; the advanced switch installs the
one fixed complex-reasoning condition targeting the chosen advanced model, or
no condition when off.

The stored record per user (`user_model_preferences.routing`, JSON) keeps the
full route shape:

| Field | Meaning |
| --- | --- |
| `enabled` | Whether Auto runs |
| `decisionModelConfigId` | Shared chat model used to score conditions |
| `decisionTimeoutMs` | Scoring timeout before falling back to the default (default 60000) |
| `defaultModelConfigId` | Model used when no rule qualifies or scoring fails |
| `threshold` | Default condition threshold, 0.5 unless set |
| `patterns` | Regex rules with scope and target model |
| `conditions` | Plain-language conditions, optional threshold, target model |
| `promptTemplate` | Scoring instructions with a `{{history}}` placeholder |
| `truncation` | `{ maxMessages, maxChars }` for the scoring branch |
| `scoringEngine` | `structured_outputs` or `decisions_api` |
| `scoringSeed` | Integer seed passed to the scoring call |
| `scoringTemperature` | Scoring sampling temperature, 0–2 (default 0) |
| `advancedModelEnabled` | Whether complex-query scoring routes to the advanced model |
| `advancedModelConfigId` | Model selected for advanced queries; kept while off |

Older stored `tiers`, `/easy` `/medium` `/hard` hints, classifier/heuristic
decision shapes, and the `readTierHint` helper remain readable for bundled
clients, but the rule router does not use them.

Auto can only run once a scoring model and a default model are set; until then
the picker shows Auto as unavailable with the missing parts named
(`routingMissingParts`).

## Tester and code map

The Routing panel's tester calls the same `routeTurn` resolver as a chat turn,
so its rule/score/reason/latency output has chat parity.

- `packages/shared/src/routing.ts` — selection modes, router row id, rule and
  settings schemas, defaults, stored-decision schema, legacy helpers, chip
  labels.
- `apps/web/lib/chat/routing/turn.ts` — builds turn facts and tool needs from
  the reconstructed messages and request tool flags.
- `apps/web/lib/chat/routing/route.ts` — resolves rules for a turn, filters
  targets by eligibility, captures scoring usage.
- `apps/web/lib/chat/routing/resolve.ts` — shared pattern → condition →
  default resolver.
- `apps/web/lib/chat/routing/classify.ts` — the one scoring model call.
- `apps/web/lib/chat/routing/prompt.ts` — branch truncation, threshold
  inheritance, prompt construction, balanced JSON score parsing.
- `apps/web/lib/chat/routing/eligibility.ts` — target/tool/vision/context
  checks.
- `apps/web/lib/chat/routing/settings.ts` — cached settings and target
  validation.
- `apps/web/lib/chat/routing/message.ts` — reads a stored decision from reply
  metadata or the data part.
- `apps/web/lib/chat/routing/cleanup.ts` — clears references to unusable
  models.
- `apps/web/components/chat/RoutingChip.tsx` — the chip beside a reply.
- `apps/web/components/settings/models/RoutingSection.tsx` — the settings
  panel and tester.

## Tests

`apps/web/lib/chat/routing/route.test.ts` covers patterns, one-call scoring,
ordered thresholds (including inclusive equality and tie behavior), defaults,
eligibility, and fallback. `routing.test.ts` covers settings parsing, legacy
hints, and chip labels. Parser tests cover balanced JSON extraction, and scoring
calls pass temperature 0 with the configured seed.

## Things this does not do

- It does not route on cost or remaining quota.
- It does not cache or reuse a previous turn's decision for retry, regenerate,
  or continue.
- It never uses the synthetic Auto row as a model for title generation, task
  roles, or background scheduled runs; those require real shared chat models
  (`isSelectableBackgroundModel`). Compaction is not routed through Auto at all.
