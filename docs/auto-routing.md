# Auto model routing

Auto is a model choice, not a switch. A chat is either **manual** — every turn
runs on the model the person picked — or **auto**, in which case the server
picks a model per turn from the tier it assigns to that turn.

There is no second "Auto" toggle and no separate tier picker: Auto appears as a
row in the model picker beside the models, and the tier picker is gone.

## What a turn does

1. **Read the request.** If the mode is auto, the turn is routed before the
   provider is called. Regenerate, retry and continue reuse the decision stored
   on the reply they redo instead of asking again; a decision whose model no
   longer exists is dropped and the turn is routed fresh.
2. **Classify.** The decision model is asked for a tier (`easy`, `medium`,
   `hard`) with a confidence and a one-sentence reason. It sees the message
   being answered, the previous user message when the turn continues it,
   attachment counts, whether tools are available, and history size. It never
   sees the person's identity, settings or other chats.
3. **Fall back when it is slow or unsure.** If the decision model misses the
   timeout (`decisionTimeoutMs`, default 2500 ms), fails, or returns something
   unreadable, an offline heuristic decides instead: hard on multi-step or
   code-shaped asks or long messages, easy on short social messages, medium
   otherwise. Either way the turn is answered — routing never blocks a reply.
4. **Stabilise.** A conversation never jumps from easy straight to hard on one
   confident-sounding message: unless the decision is confident (≥ 0.75), a
   two-tier jump steps through the middle tier.
5. **Resolve the tier to a model.** Each tier names a model config plus
   fallbacks. A tier whose model is disabled, per-user, missing, or unable to
   run the request (images, tools, context window) falls through its fallbacks
   and then the other configured tiers. If nothing fits, the chat's own model
   is used. The decision records `fallbackFrom` when it did not get its first
   choice.
6. **Answer and record.** The decision travels to the client as a
   `data-routing` part before the first token, so the chip appears while the
   reply streams, and is stored on the assistant message as
   `metadata.routing`, where it survives reloads and is reused by retries.

The chip reads `Auto · Hard` (translated in every locale). It names the tier,
not the model, because the tier is the promise: a bigger tier for a harder
turn.

## Per-message override

A message may start with `/easy`, `/medium` or `/hard`. The hint wins over the
classifier for that one message, the prefix is stripped before the model sees
the text, and the decision records `source: "user_hint"`. The hint is read
server-side from the message text, so it works from any client.

## Settings

Settings → Models → Routing holds one record per user
(`user_model_preferences.routing`, JSON):

| Field | Meaning |
| --- | --- |
| `enabled` | Whether Auto is offered in the picker at all |
| `decisionModelConfigId` | The model the router asks for a tier |
| `decisionTimeoutMs` | How long to wait before the heuristic answers |
| `tiers.{easy,medium,hard}` | `{ modelConfigId, fallbackModelConfigIds }` |

Auto can only run once a decision model and at least one tier model are set;
until then the picker shows Auto as unavailable with the missing parts named
(`routingMissingParts`).

## Code map

- `packages/shared/src/routing.ts` — modes, tiers, decision schema, settings
  schema, hint parsing, chip labels.
- `apps/web/lib/chat/routing/` — `turn.ts` (entry point), `classify.ts`
  (decision model call), `heuristic.ts` (offline fallback and stability),
  `route.ts` (tier → model resolution and eligibility), `settings.ts` (cached
  settings with a legacy role fallback), `message.ts` (reading a stored
  decision), `prompts.fixture.ts` (the 40-prompt yardstick).
- `apps/web/components/chat/RoutingChip.tsx` — the chip beside a reply.
- `apps/web/components/settings/models/RoutingSection.tsx` — the panel.

## Tests

`lib/chat/routing/routing.test.ts` runs all 40 fixture prompts through the
fallback heuristic and asserts the fallback never drops below medium for a long
message and never calls a continuation easy. The fixture's `tier` field is the
ground truth for the decision model: change routing behaviour by arguing
against those 40 cases, not by rewriting one of them.

## Things this does not do

- It does not measure answer quality. Tiers are a promise about effort, not a
  score; if a hard turn comes out thin on the easy model, the fix is the tier's
  model, not the router.
- It does not route on cost or remaining quota.
- It does not trust stored settings blindly: a missing model is skipped at read
  time rather than making the settings unreadable.
