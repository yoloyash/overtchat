# Host Connector guidance

This workspace is the host-native bridge between an OvertChat server and local
or SSH-hosted coding agents. It maintains an authenticated outbound connection,
runs provider sessions through `@overtchat/agent-runtime`, and sends their state
back using contracts from `@overtchat/agent-bridge`.

## Architecture

- `src/cli.ts`, `src/config.ts`, and `src/service.ts` own pairing, persisted
  credentials, command routing, and systemd/launchd/Task Scheduler user-service installation.
- `src/client.ts` owns the server connection, reconnect behavior, command
  stream, event delivery, acknowledgements, and connector instance lock.
- `src/daemon.ts` dispatches bridge requests, manages live agent sessions, and
  coordinates command execution with durable state.
- `src/state.ts` persists command deduplication, durable outbound events,
  session descriptors, and queued messages across reconnects and restarts.
- `src/timeline.ts` is the canonical per-session event history used for replay
  and synchronization. Live session events are recoverable hints derived from
  this timeline.
- `src/runtime.ts` and `src/ssh.ts` adapt local or SSH process execution to the
  runtime package. SSH targets remain OpenSSH aliases; the connector does not
  manage private keys.

The connector is outbound-only and does not run a listening server. It does
provide shell access: workspace terminals run an interactive shell on the
workspace host and stream it through the server's terminal relay over an
outbound connection, so terminal input is remote shell access for whoever the
server authorizes. Terminal input and output never enter the agent RPC queue or
the durable journal: typed secrets must not reach disk.
Changes to command handling or event delivery must preserve journal-before-ack
ordering, command deduplication, and timeline recovery across restarts.

The connector owns each session's display transcript. Metadata updates (model,
effort, permissions, usage, name) never reimport provider messages, and a
restart seeds the runtime from the complete durable timeline, never from a UI
history window. Only an initial import, `/reload`, a rewind or a provider reset
replaces history, and it replaces it whole: never carry `custom` or
`toolResult` rows across by role or old position.

A runtime marks a snapshot whose rows it did not replace. The timeline records
such a snapshot as an `overtchat_session_state` event holding only the fields
that changed, and sends that event to subscribers that asked for state events;
the others are sent a snapshot of the session in its place. A snapshot that
replaces rows is always recorded and sent whole.

Run the workspace tests, typecheck, and build before finishing. Changes to
transport or persistence require the corresponding client, daemon, state, and
timeline tests.
