# Web app guidance

This workspace is the self-hosted OvertChat product: a Next.js server, the
browser client, the mobile API, and the SQLite persistence layer. SQLite is the
application source of truth. A reply in progress is held in the server process,
where any client can read it and read it again after losing its connection.

## Architecture

- `app/api` serves browser, desktop, and mobile clients. Every other path is
  served by `app/[[...slug]]`, which renders the client-only UI in `spa/`.
- `spa/` is the browser application: TanStack Router routes, loaders, and the
  `App` entry. The desktop app bundles the same `App`. UI code reaches the
  server only through `/api`, resolved with `apiUrl()`. It must not import
  server modules or `next/*` routing, image, or header APIs.
- Route loaders and `beforeLoad` guards read data through the `queryOptions`
  in `lib/queries`, so the hooks start with that data already cached. A missing
  resource redirects, and any other failure surfaces as an error.
- `components/AppShell.tsx`, `components/Sidebar.tsx`, and
  `components/chat/ChatArea.tsx` form the main browser application.
- `lib/db` owns schema, queries, transactions, migrations, and search indexing.
- `lib/providers` owns provider definitions, model discovery, generated model
  metadata, protocol adapters, and AI SDK model construction.
- `lib/chat` owns chat request validation and message helpers; `lib/streams`
  owns cancellation and optional reconnectable-stream integration.
- `lib/capabilities` validates search and speech configuration;
  `lib/db/serverCapabilities.ts` persists it.
- `lib/voice` owns realtime-session tickets, browser transport, audio
  delivery, session leases, and service availability. Voice and text
  turns share canonical messages and generation in `lib/chat/run.ts`. Chat kind
  is legacy provenance; it does not restrict input mode.
- `lib/agents` owns Agent Connections projections and access rules.
  `lib/agents/connector` owns the authorized web-side connector relay.
- `lib/mcp` owns MCP configuration, connections, tool bindings, and lifecycle.
- `lib/integrations` owns each user's sign-in to their own outside account
  (Google) and the integrations it covers (Gmail, Google Calendar): the
  operator's OAuth client, sign-in, token refresh, and the chat tools that use
  them. It is unrelated to the Host Connector.
- `lib/queries` owns client-side React Query keys, queries, and mutations.

## Authentication boundaries

Better Auth sessions authorize browser and mobile APIs. Clients on other
origins, such as the desktop app, send the session token as
`Authorization: Bearer` through Better Auth's bearer plugin, so routes resolve
sessions only through `auth.api.getSession()`. Database operations must also
scope resources by the authenticated user; checking only that a session exists
is insufficient.

The operator's OpenID Connect provider is read from the environment in
`lib/auth/oidc.ts`; there is one, and no settings UI for it. `/api/sign-in-methods`
is public and tells every client what the login screen offers. Turning
passwords off is enforced on the server's password sign-in, and clients hide
what an account without a password cannot use. With passwords off, the login
page in a browser goes straight to the provider unless the person just signed
out or a sign-in failed. Desktop and mobile sign in
through the system browser and trade a one-time code for their own session
(`app/api/native-sign-in`, `lib/auth/native-sign-in.ts`); see
`docs/development.md#identity-provider-sign-in-validation` before changing
either.

`proxy.ts` applies CORS to every `/api` route for the origins allowed by
`lib/cors.ts`; routes do not set CORS headers or export `OPTIONS` handlers.
Increment `CLIENT_API_LEVEL` in `@overtchat/shared/ping` when a change breaks
existing bundled clients.

Host Connector routes authenticate connector tokens. Internal management routes
authenticate `OVERTCHAT_MANAGEMENT_SECRET`. Keep both separate from user
sessions, and never expose connector tokens, management secrets, provider keys,
integration tokens or OAuth client secrets, or executable MCP configuration
through user APIs.

Realtime voice browser routes require the user session and issue short-lived,
chat-bound tickets. Internal voice routes independently authenticate
`VOICE_SHARED_SECRET` and verify the ticket; the sidecar must not become a
trusted substitute for user authorization.

Initial administrator creation requires the operator's one-time setup code and
atomically consumes setup authorization. Public signup cannot bypass this;
administrators create subsequent users through Better Auth's admin path.
See [initial setup](../../docs/deploy.md#install).

## Chat and persistence

`lib/chat/run.ts` is the shared streaming orchestration boundary for text and
voice; API routes authenticate and adapt transport. Validate and
authorize the complete request, resolve the provider and project, inline
uploads, and convert messages before mutating persistent state.

Saved turns use `commitChatTurn()` and `completeChatStream()` from
`lib/db/chatTurns.ts`. Preserve their transaction boundaries, stream-ID
ownership, edit/regenerate truncation, message and FTS consistency, usage
recording, and partial-response behavior.

Temporary chats do not claim streams or persist chats, messages, titles, search
records, or usage.

A fork (`lib/db/chatFork.ts`) starts a chat from another one's messages up to
one reply. Message IDs are unique across chats, so the copies take new ones:
anything a message stores about another message by ID must be carried over in
`lib/chat/fork.ts`, as the interface action and the context checkpoint are.

A handoff (`buildChatHandoffContext` in `@overtchat/shared`) turns a chat's
messages up to one reply into the context of a new agent session. It reuses the
agent fork's draft slot and `/agents/new`, but passes `handoff=1` so the agent
can still be chosen: unlike a fork, it has none yet. Only administrators with
an agent workspace can hand off, as agent sessions run commands on the
connector's machine. A chat loads its history in pages, so the context must be
built from the complete list, not just the messages already on screen.

Attached history travels inside the first prompt, since that is what a provider
stores. `splitAgentPromptHistory` in `@overtchat/agent-bridge` tells it from
what was typed by its heading and `AGENT_HISTORY_END`, and the transcript, the
session title, the session list and find all read the typed part through it. A
builder of attached history must keep both markers.

A saved chat's reply is published to `lib/streams/reply-events.ts` as it is
generated, and runs to its end whoever is reading. A send that accepts JSON is
answered with a receipt naming the reply (`{ streamId }`); the client then reads
`GET /api/chat/{id}/stream?stream=<id>&after=<n>`, where `n` is the number of
the last event it received, so a lost connection costs nothing. Every read
opens with a comment frame, which sends its headers before the reply's next
event, and writes another after 25 seconds of silence. The events are kept
for five minutes after the reply ends, so a reader that attaches late still
reads the reply as it ran; a short reply can be over before its first read
arrives. After that the stream route answers 204 and `/stream/status` carries
the saved result. Clients from before receipts read the
reply as the send's response body and the unnumbered `GET /stream`; keep both
working, since the mobile app has no API-level gate. The events live in one
process, as the cancel registry does, so this delivery is correct for a
single-replica deployment and does not replace SQLite persistence.

The browser reads replies through `ChatReplyTransport` from `@overtchat/shared`,
the one reader both clients use: it keeps the stream it gives the chat open
while it reconnects, so a lost connection is never a failed reply. Only the
server says how a reply ended. `lib/chat/useChatGeneration.ts` joins a reply
that is already running, takes the saved message of one that ended out of
sight, and shows "Reconnecting…" when a break lasts. It asks the transport
what the reply is doing (`find`) before it calls the chat's `resumeStream`,
and names the reply when it does: `resumeStream` with nothing to read sets the
chat idle, even in the middle of a send. `e2e/reply-reconnect.spec.ts`
cuts real connections through `e2e/helpers/cuttable-proxy.ts`; the browser's
offline switch leaves an open stream alone.

Messages persist AI SDK `UIMessage` identity, role, parts, and metadata.
Rendering, attachments, export, and search extraction consume that
representation; do not introduce a parallel plain-text message model.

## Providers and tools

Provider identity comes from `model_configs.provider_id`, never from endpoint
URLs. Adding a provider requires its catalog definition, one adapter under
`lib/providers/server/adapters`, registry wiring, discovery behavior, and
contract tests. Chat routes must remain provider-neutral.

A router is a `model_configs` row whose `router` column holds its routes
(`lib/model-config/router.ts`, `lib/db/modelRouters.ts`). It has no connection:
its connection columns are placeholders, so nothing may build a model from a
router row. `lib/chat/run.ts` asks `lib/chat/routing` once per turn for the row
that answers, and the reply's `routing` metadata names it. The chat keeps the
router's ID, so its next turn is routed again. A router never names another
router. Clients select a router by its ordinary model ID, and the admin list
leaves routers out unless asked with `routers=1`; keep both, since the mobile
app has no API-level gate.

Several image models can be enabled at once. `listImageModelConfigs()` in
`lib/db/modelConfigs.ts` returns them with the default first: the marked one
(`image_default`) while it is enabled, else the first in list order. The first
image model enabled is marked, and an administrator can mark another. A chat
request and a voice session may name one as `imageModelId`, and a chat model
may name one as its own (`model_configs.image_model_id`);
`createImageTools()` takes the request's, then the chat model's, then the
default, passing over one that is no longer offered, and sends an edit to the
first model that can edit when the chosen one cannot. Clients choose the
model they show through `chosenImageModel` in `@overtchat/shared`, the same
rule. A chat on a router follows the router's row, which names none. `/api/capabilities` lists them as `images.models`, and the
fields beside the list keep describing the default: keep them, since the
mobile app has no API-level gate.

`lib/providers/server/model-catalog.json` and its manifest are generated,
committed inputs for offline capability and pricing defaults. Update and
validate them through the catalog scripts; commit both artifacts.

Web search and URL retrieval go through `@yoloyash/web-basics`, which owns
redirect, extraction, size, and SSRF policy.

`inlineUploads()` includes each message's documents up to a budget derived
only from the model, so saved messages render identically across turns.
`lib/chat/file-tools.ts` reads the rest. Its results store character ranges into
immutable uploads, never document text, and are rehydrated during replay. See
[attachment reading](../../docs/development.md#chat-attachment-reading-validation).

Model-created documents are the saved results of their tool calls in
`lib/documents/tools.ts`: each result is a complete version. Keep them in
message parts rather than a separate table so history operations stay
consistent. A `read_document` result stores the version and character range it
read, never the text, and is rehydrated from that version during replay. See [documents](../../docs/development.md#model-created-documents-validation).

`lib/sandbox` calls the optional code sandbox over HTTP; the app never runs
model code itself. Files a run returns become the user's uploads, and run
results keep only their `/api/uploads` references, which replay, sharing, the
library and the orphan sweep resolve like other uploads. Only owner upload URLs
reach models; share URLs are for public rendering. See
[code execution](../../docs/development.md#code-execution-validation).

MCP input is validated in `lib/mcp/schema.ts`. STDIO configuration remains
structured as command, arguments, environment, passthrough, and working
directory. `lib/mcp/manager.ts` scopes runtimes by user and chat; release
bindings after generation and preserve invalidation, idle-close, and
chat-deletion cleanup. A turn is given the servers its chat chose
(`chats.mcp_server_ids`, set by a request's `mcpServerIds`); a chat without a
choice follows the user's own settings. A client that sends none leaves the
chat's choice alone. Tools an administrator switched off
(`mcp_servers.disabled_tools`) are never bound, for anyone.

## Agent Connections

`lib/agents/connector/broker.ts` owns live connector channels, request dispatch,
reconnect handling, and subscriptions. It is process-local; durable connection,
workspace, and session metadata belongs in `lib/db`.

`lib/agents/sessionReplica.ts` re-exports the bridge's shared client replica
helpers for connector snapshots and ordered events. It is not an independent
runtime or persistence layer.
Preserve cursor, epoch, and sequence reconciliation when changing the
agent-session APIs or SSE client.

A client that opens or subscribes with `state=1` receives a change that left
the transcript rows alone as an `overtchat_session_state` event with the
changed fields. A client that does not is sent a snapshot in its place; keep
that path working, since the mobile app has no API-level gate.

A command can have an unknown outcome when the connector disconnects. Do not
automatically replay it unless the connector command journal makes that
operation replay-safe.

Protocol payloads come from `@overtchat/agent-bridge`. Provider transcript
normalization remains in the runtime/connector. `lib/agents/presentation.ts`
re-exports the shared transcript projection from
`@overtchat/shared/agent-presentation`; browser-specific rendering stays in
`components/agents`.

## Database and startup

`lib/db/schema.ts` is authoritative. Generate and review a Drizzle migration
after schema changes and commit both. Published migrations are immutable.

Changes to searchable message data must update `lib/search/extract.ts` together
with the FTS schema, triggers, migrations, and focused tests.

`npm run auth:generate` replaces `lib/db/schema.ts` with Better Auth's fragment.
Use the result as an update source, restore the application tables, and only
then generate a migration.

`instrumentation.ts` is the Node.js startup boundary for migrations, capability
defaults, and maintenance. The production build uses standalone output; add
runtime files that imports cannot trace to `next.config.ts`.

## Client conventions

React Query owns remote client state. Define reusable keys in
`lib/queries/keys.ts` and update or invalidate affected caches after mutations
and stream completion.

Shared theme values come from `@overtchat/shared/theme.css`; web-specific tokens
remain in `app/globals.css`.

Use `@/*` for workspace imports. Run focused tests while iterating, then the web
typecheck, lint, and build. Auth, chat persistence, migrations, connector
transport, and import/export changes require their relevant integration or E2E
coverage.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
