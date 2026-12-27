# Mobile app guidance

This workspace is the Expo/React Native client for an operator-selected
OvertChat server. Run Expo interactively from `apps/mobile`; native module
changes require rebuilding the development client.

## Product boundary

The server URL is selected at runtime and stored on the device. Mobile supports
account settings and server administration through authenticated APIs. Server
installation and first-user signup remain outside the native app.
Advanced MCP and agent workspace setup can open the matching web settings page.

## Architecture

- `src/app/_layout.tsx` owns root providers and protected routing between server
  selection, login, and authenticated routes. At launch it keeps the splash
  screen up until the session is known (`src/lib/auth/launch.ts`), so a
  signed-in user never sees the login screen; after that the screens stay
  mounted through every session check.
- `src/app/(authed)/_layout.tsx` owns the active chat session and authenticated
  navigation stack. The drawer selects chats and projects through
  `src/lib/chat/session.ts`.
- Android's share sheet offers OvertChat for images, documents, text and links
  (`expo-sharing`, whose MIME types are set in `app.json`). A share opens the
  app with `overtchat://expo-sharing`, which `src/app/+native-intent.ts` keeps
  from routing and announces; `src/lib/chat/useSharedContent.ts`, run by the
  authenticated layout, opens it in a new chat. Files upload as picked ones
  do, text waits in the message box, and nothing is sent. Only shared files
  are resolved: resolving a shared link would fetch it. A share made while
  signed out waits until sign-in. `plugins/withAndroidShareIntents.js` makes
  the activity drop a share that Android hands over again with a restored
  activity. iOS has no share extension.
- `src/app/(authed)/settings` owns the settings stack. Admin destinations use
  `AdminGate`; server APIs independently enforce authorization. Keep credentials
  out of persisted caches and preserve settings scope (device, account, server).
- `src/lib/server-url.ts` owns the selected server. `src/lib/auth/client.ts`
  creates the Better Auth client for that server, and `src/lib/api.ts` is the
  authenticated HTTP boundary.
- The chat screen first hydrates persisted messages through React Query, then
  runs the AI SDK `useChat` hook over `ChatReplyTransport` from
  `@overtchat/shared`, the reply reader the web app also uses. A send returns a
  receipt and the reply is read from the server by event number, so a
  connection Android takes from a locked or backgrounded app is read again when
  the app is back and is never a failed reply; only the server says how a
  reply ended. `src/lib/chat/replyLifecycle.ts` tells the reader when the app
  may use the network, and `src/lib/chat/useChatGeneration.ts` joins a reply
  already running and takes the saved message of one that ended out of sight.
  Chat completion invalidates the shared chat and message query keys.
- `src/lib/storeReview.ts` decides when to ask for the system's rating prompt:
  after a finished chat reply or agent turn, once the app has worked for the
  person for a while, a few times a year at most. `src/lib/agents/turnReview.ts`
  takes an agent turn's outcome from the session list. Its counts stay on the device. Both stores forbid
  a question of our own before the prompt, and a button that opens it: the row
  in About links to the store page instead.
- Server-state hooks live under `src/lib/queries`; reusable keys are defined
  only in `src/lib/queries/keys.ts`.
- The chat list, the project list, the model list, each opened chat's
  messages, the agent list and each opened agent session are also kept on the
  device (`src/lib/queries/deviceCache.ts`), in an `expo-sqlite` file scoped
  to the server and account, so a screen draws the last answer while the
  server is asked again. Only the query keys `savedOnDevice` names are kept:
  add one only when its answer holds no credential, and raise `CACHE_VERSION`
  when a saved answer changes shape. An answer equal to the copy is not
  written again, which is what lets a polled list be kept. Signing out
  deletes the file, since rows deleted from it would stay in its log, and
  empties the image library's cache (`src/lib/imageCache.ts`), which holds
  the images of the account's chats and agent sessions. A
  chat's copy goes when the chat is deleted here, when the server answers 404
  for it, or when the chat list no longer names it. A copy may be behind the
  server, so a chat opened from one can be read but not acted on until the
  server has answered (`useAwaitingServer`): sending, editing, regenerating,
  voice and joining a running reply wait. If the answer differs, the screen
  takes it in place (`src/lib/chat/chatSeed.ts`). Gate any new action that
  builds on a chat's messages the same way. An agent session has no request
  to restore it, so `useAgentSession` reads its copy before starting the
  stream, which resumes from the saved cursor, and saves it at most once a
  second while rows arrive and when the session is left.
- Chat rendering and input behavior live under `src/components/chat`; the
  drawer and its project/chat mutations live under `src/components/drawer`.
- `MarkdownBody` draws replies, reasoning, documents and agent messages with
  `react-native-enriched-markdown`, which lays Markdown out in native text
  views and highlights fenced code natively. `CodeBlock` fences code that comes
  from outside a reply for the same renderer. Keep the props it passes
  (`markdownStyle`, `renderers`, handlers) at one identity between updates, or
  the native view restyles the whole message on every streamed chunk. A file a
  run returned replaces an image, or a line that is only its link, through
  `renderers`. Tables and code blocks pan sideways in native scrollers, so
  keep `MarkdownBody` out of any `Pressable`: on Android a `Pressable` that
  takes the touch keeps every later move from them. `selectable` turns on
  native text selection and the copy menu a held table or code block opens;
  both need the long press, so a reply's actions are buttons under it and
  nothing around a selectable body listens for one.
- `MessageList` stays at its end through `src/lib/chat/endFollower.ts`, which
  holds whether the list follows and moves it each time the content is laid
  out at a new height. Leave FlashList's `autoscrollToBottomThreshold` off: it
  follows only growth smaller than the threshold, so a reply that caught up in
  one step after the app returned left the list behind.
- The drawer has two halves, Chat and Agents, switched by a toggle that
  administrators see; `src/lib/agents/sidebarMode.ts` derives the half from
  the open route and remembers where each was left. The Agents half
  (`src/components/drawer/AgentsDrawer.tsx`) lists every session grouped by
  what it needs or by folder, with the state derived by
  `@overtchat/shared/agent-attention`, which the web sidebar shares. Agent
  conversations are drawer destinations at `(drawer)/agent/[id]`;
  `src/app/(authed)/(drawer)/agents` is the Agents stack: the new-session
  home with machine, folder and agent pickers, history, and a folder. Agent
  transcripts, settings, and interaction sheets live in
  `src/components/agents`; authenticated queries and commands live in
  `src/lib/queries/agents.ts`.
- Mobile does not expose workspace file browsing. Tool command, change, and
  output details use `AgentToolDetails`; these are supplied by the agent and do
  not fetch workspace files. Approval actions preserve provider response values.
- `AgentTranscript` is an inverted `FlatList`, so offset 0 is the newest
  content. Keep its `maintainVisibleContentPosition` constant: iOS reapplies
  the anchor from the last update made with it enabled. Following the newest
  content and holding an expanded row in place are handled in the component.
- `src/lib/agents/stream.ts` owns the foreground SSE lifecycle. Use bridge
  replicas for cursor/epoch reconciliation, abort subscriptions while away,
  and reconcile before reconnecting. Never automatically retry agent commands.
  Hermes copies strings on slice and concatenation, so parsing must stay
  linear in the bytes received; per-line buffer copies froze the JS thread on
  large bursts.
  Drafts and unresolved message identities are scoped to server, user, and
  session in `src/lib/agents/drafts.ts`.

## Platform constraints

Better Auth stores the mobile cookie in SecureStore. Use `authFetch` for
authenticated requests; cookie reads are asynchronous. Authentication upgrade
and native validation are documented in
`docs/development.md#authentication-upgrade-validation`. Changing servers must
also reset the cached auth client.

Signing in with the server's identity provider opens the system browser
session (`src/lib/auth/providerSignIn.ts`) and returns through
`overtchat://login` with a one-time code, which only the app that started the
sign-in can trade for its session. Never load the provider in a web view. See
`docs/development.md#identity-provider-sign-in-validation`.

`src/polyfills.js` must load before the AI SDK streaming stack. Test streaming
on both Android and iOS after changing the transport or its polyfills.

Do not build highlighted code from one `<Text>` per token: Android lays out a
text view in time quadratic in its styled fragments, which froze the app on
blocks of a few hundred lines. The `enriched-markdown` block in `package.json`
selects the renderer's native features; `npm ci` downloads its highlight
grammars in a postinstall step that needs the npm registry and github.com, and
a change to the block takes effect on the next native build.

The React Compiler is on (`experiments.reactCompiler`) and memoizes components
and hooks, but it silently skips one whose code breaks a rule it relies on: a
ref read or written while rendering, `try` with `finally`, a hook reached
through a call such as `getAuthClient().useSession()` (use `useAuthSession`).
A skipped component gives its children new callbacks and objects on every
render. `src/reactCompilerCoverage.test.ts` fails when a file outside its known
list is skipped; fix the code instead of adding to the list. A streamed update
replaces every part of the message being written with a new object, so rows
drawn from parts compare them by content (`src/lib/equal.ts`), and handlers
passed to memoized children go through `useStableEvent`.

`metro.config.js` turns on inline requires for this repository's own modules
(the app and the workspace packages), so each is evaluated when its code first
runs instead of as the bundle loads. A module that has to run at launch for
what it sets up, not for what it exports, needs an `import "x"` with no names
in `src/app/_layout.tsx`. Libraries are left as published: several set
themselves up while they are imported.

`orientation` stays `portrait` in `app.json`. That keeps iPhones and Android
phones in portrait from the launch screen on, while iPads rotate regardless.
`plugins/withAndroidTabletRotation.js` lifts the lock on Android screens 600dp
and wider as the activity starts. Judge a tablet by the screen's shortest
side, never by the app's window: a window loses the taskbar's height in
landscape. From 840 points of width the drawer is a sidebar beside the content
that `SidebarButton` hides and brings back, and conversations keep to the
reading column in `src/lib/layout.ts`.

On iPadOS 26 and later an app in a resizable window has the system's window
controls over its top-left corner, and the safe area does not include them. A
native header moves its buttons aside by itself. Anything drawn in JavaScript
at that corner (the drawer header's button, the drawer's first row) takes its
offset from `useWindowControlsInset` in `src/lib/windowControls.ts`, which
reads the local module in `modules/window-controls`.

The platform HTTP clients would write the server's responses, chat text
included, to a cache on disk that signing out does not reach: the shared URL
cache on iOS (`Library/Caches`), React Native's client cache on Android
(`cache/http-cache`). The local module in `modules/http-cache` turns both off
when the app starts and deletes what earlier versions wrote. Do not give a
client that talks to the server a cache on disk.

Navigation headers and safe-area behavior are owned by Expo Router. Android
drawer behavior currently relies on `predictiveBackGestureEnabled: false` in
`app.json`; test gestures and system-bar insets before changing navigation.

Use `@/*` for `src` imports and `@overtchat/shared/theme.rn` for shared theme
tokens. Run the mobile typecheck before finishing.
Agent transport and command changes also require `npm run test -w apps/mobile --`.
See `docs/development.md` for development validation and `docs/deploy.md#mobile`
for Android and iOS installation.
