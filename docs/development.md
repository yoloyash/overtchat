# Development

Use Node 22 and npm 10.9.8. From the repository root:

```sh
npm install
npm run dev
```

The full development stack supports Linux and macOS and requires Docker for
Redis. On other platforms, use `npm run dev:web` to run the web app only.

The command starts the web app, an isolated Redis container, and a source Host
Connector. Open [localhost:4717](http://localhost:4717). On an empty database,
use the setup code printed by the web server to create the first administrator
account. The code is tied to `BETTER_AUTH_SECRET` and survives restarts with the
same database and secret.

Ctrl-C stops web and connector processes; `npm run dev:down` stops the retained
Redis container. Disposable connector state lives in `.overtchat-dev/`, separate from production.

## Environment and commands

Development runs with checked-in defaults; copying `.env.example` is optional.
That file is a reference for manual source configuration. Managed installations
use `overtchat setup`, which generates their environment separately.

Defaults are in `apps/web/.env.development`; machine-specific values belong in
`apps/web/.env.local`. The root `.env` configures source development;
`apps/web/.env` must remain a symlink to `../../.env`. For another development
origin, configure `EXTRA_TRUSTED_ORIGINS` and Next.js `allowedDevOrigins`.

| Command or variable | Purpose |
| --- | --- |
| `npm run dev:web` | Web only |
| `npm run dev:mobile` | Expo client |
| `npm run dev:desktop` | Electron client, with the web UI hot-reloaded from source |
| `npm run dev:site` | Public site |
| `npm run dev:reset-connector` | Reset an incompatible disposable connector journal |
| `npm run dev:managed` | Exercise production provisioning from the worktree |
| `OVERTCHAT_DEV_PORT` | Override the web port |
| `OVERTCHAT_DEV_REDIS_PORT` | Override the development Redis port |

Chat generation runs on the server. SQLite persists its status and completed
messages; the server process holds a running reply's live events, so a client
that lost its connection continues from the last event it received. The Redis
container the stack starts is no longer used by the app.

## Dependency updates

Use the pinned npm 10.9.8 for dependency changes, including Dependabot PRs.
After updating dependencies, regenerate the lockfile from the repository root:

```sh
npm run deps:lockfile
```

This regenerates `package-lock.json` without installing packages or running
lifecycle scripts. Review the diff for unrelated version, integrity, or
dependency changes. Avoid hand-editing dependency flags or adding overrides just
to repair lockfile metadata. The Validate workflow regenerates the lockfile and
fails if it changes; `npm ci` alone does not detect all dependency-flag drift.
Run `npm ci`, `npm run deps:check`, and the affected workspace checks after
regeneration.

When a workspace raises a version range, npm can keep the old copy at the root
and nest the new one under that workspace, so both versions end up installed.
Try `npm update <package>` first; `npm dedupe` fails with `ERESOLVE` in this
repository. If the update fails or still leaves two copies, start again from the
lockfile on `main`. Delete the root `node_modules/<package>` entry, and the
entries nested under it, for each package you are updating. Then rerun the
install command: `npm install <package>@<version> -w <workspace>`, or
`npx expo install` from `apps/mobile`. npm resolves those packages again and
writes every entry itself. Delete only entries the install resolves again: the
packages it installs and their dependencies. `npm run deps:lockfile` does not
add a deleted entry back, so any other package you delete disappears from the
lockfile. Confirm a single version with `npm ls <package>`, and check that a
second `npm run deps:lockfile` changes nothing.

`@openuidev/lang-core` reports each install to its vendor from a postinstall
script: a hash of the Git origin plus OS, Node.js and npm versions. The
Dockerfile and the CI workflows set `OPENUI_TELEMETRY_DISABLED=1` to stop it.
Set that variable or `DO_NOT_TRACK=1` in your shell to do the same for local
installs; a workflow that adds an `npm ci` step needs it too.

Keep Better Auth and its Expo package aligned across web and mobile, including
the pinned `auth` CLI in the web workspace. Web/mobile Vitest and the web
`@vitest/ui` package are pinned to the same patch: Better Auth's optional Vitest
peer can otherwise make npm 10 resolve mismatched Vitest/UI peers and crash with
`Cannot read properties of null (reading 'edgesOut')` when adding auth plugins.
Update those test-package pins together and verify plugin installation in a
disposable copy before changing this constraint. Do not use `--legacy-peer-deps`
or `--force` for normal installs or CI.

KaTeX is pinned to 0.18.2 in the web workspace and a root npm override. The
Streamdown math, rehype-katex, Mermaid, and micromark math packages still
declare 0.16 ranges, which carry the trust-restriction vulnerability fixed in
0.18.2, and mixing 0.16 markup with 0.18 CSS breaks equation layout. Keep both
pins aligned, and remove the override once upstream ranges allow the patched
version. Validate changes with:

```sh
npm run test -w apps/web -- lib/chat/markdown-math.test.tsx
E2E_PORT=4791 npm run test:e2e -w apps/web -- math.spec.ts mermaid.spec.ts
```

A root npm override keeps `cross-spawn` on `^7.1.2`. `@opencode-ai/sdk` pins
7.0.6 exactly, which has Windows command and argument injection advisories
fixed in 7.1; every other dependent's range already allows 7.1. Remove the
override once `@opencode-ai/sdk` allows a patched version. Don't raise it to 8:
that release is an ES module with a different API, and the dependents use 7.

### Authentication upgrade validation

The compatibility test checks password hashes, signed cookies, desktop bearer
tokens, restart, sign-in, and sign-out from a fixture generated with an older
Better Auth against the current configuration and migrated schema.

```sh
npm run test -w apps/web -- lib/auth/upgrade-compatibility.test.ts lib/auth/initial-setup.test.ts lib/auth/password-recovery.test.ts
npm run typecheck -w apps/mobile
npm run test -w apps/mobile
E2E_PORT=4791 npm run test:e2e -w apps/web -- initial-setup.spec.ts users.spec.ts desktop-updates.spec.ts attachment-security.spec.ts
```

Compare generated auth table definitions with `lib/db/schema.ts` before adding
a migration. The auth CLI cannot load transitive `server-only` imports; generate
in a disposable checkout with those markers temporarily removed. Never replace
the complete application schema with only the generated auth fragment.

On a real phone, verify login, force-quit/reopen, background/foreground, sign-out,
and authenticated image previews/uploads. Better Auth reads SecureStore
asynchronously: imperative requests await `getAuthCookie()`, while rendered
image sources and notification scopes use `useAuthCookie()` and wait for a
resolved cookie. An old server/account's pending read must never populate the
new identity. Test push registration with a build signed for push notifications;
an isolated wildcard-profile build cannot establish APNs delivery.

## Model catalog refresh

The weekday `Refresh model catalog` workflow fetches models.dev, validates the
generated catalog and manifest, and opens or updates `automation/model-catalog`.
Text rates come from `api.json`; image generation rates exist only in the
experimental v2 feed, so the generator reads `image_cost` from there and fails
rather than dropping them if that feed moves or changes shape. To run the same
validation locally:

```sh
npm run catalog:generate
npm run catalog:check
npm run test -w apps/web -- \
  lib/providers/server/model-catalog-artifacts.test.ts \
  lib/providers/server/model-catalog.test.ts \
  lib/providers/server/model-cost.test.ts
```

Commit both generated artifacts together. Lookup and cost arithmetic tests use
`model-catalog.fixture.ts` for fixed inputs; do not regenerate this fixture or
assert fixed provider prices or limits against the changing catalog. A
legitimate upstream price change should produce a catalog diff for review
without failing a test that expects yesterday's prices.

## Translations

Interface text for the web, desktop and mobile clients lives in one catalog,
`packages/shared/src/i18n/resources`: `en/` is the source, with one file per
product surface, and each other language is a directory of the same files and
shape. `@overtchat/shared/i18n` exports the
single i18next instance, the supported languages, and how a device's language
list maps to one of them. The choice is a device preference like the theme:
"System" by default, saved in browser storage on web and desktop and in
SecureStore on mobile.

What is translated is the text a client owns: labels, buttons, empty states,
confirmations, toasts, and accessibility labels. These stay as they are:

- Product, provider, model and font names, code, commands, file paths, URLs,
  and key names.
- What a person or an agent wrote, and anything a server or connector
  authored: API error messages, agent and tool output, push notification text.
- Everything a model reads: system prompts, tool descriptions and tool
  results. The server never changes the instance's language, so a shared
  helper it calls returns English.

Writing text:

- In a component or hook, `const { t } = useTranslation()` and `t("key")`.
  Never translate at module load: a constant table holds ids or keys, and the
  component that draws it calls `t()`.
- A language change takes effect in place: nothing is reloaded or redrawn
  from scratch, so text must be tied to the language where it is drawn. A
  helper whose result a component draws takes the translate function as a
  parameter (`t: TFunction`) and the component passes the one from
  `useTranslation()`; a memo that builds text lists `t` as a dependency. The
  mobile client's React Compiler caches a helper's result on its arguments,
  so a helper that reads the language on its own keeps the old language.
- `i18n.t()` from `@overtchat/shared/i18n` is for text made at the moment
  something happens and then handed off: a toast, an alert, a thrown error,
  text copied or shared. It is also what the server passes to a helper that
  takes `t`.
- Dates, times and numbers a person reads are formatted with the locale from
  `useFormatLocale()` (or `formatLocale()` where `i18n.t()` is allowed): the
  active language, in the device's regional form when it has one. Never pass
  `undefined` as the locale, which follows the device even when the person
  chose another language. A fixed `"en-US"` is only for text a model or the
  server reads.
- Name keys for the product surface and the meaning, not the component:
  `settings.appearance.theme.title`. Web and mobile share a key when the text
  and meaning are the same; a different meaning gets its own key even when the
  English matches.
- One sentence is one string, with `{{variables}}` inside it. Do not join
  translated pieces, add an "s", or change the case of a translated string in
  code; word order, plurals and case differ by language.
- A count uses `key_one` and `key_other` and passes `count`. Each language
  file carries the plural forms its own grammar has, which the catalog test
  checks against `Intl.PluralRules`. Hermes has no `Intl.PluralRules`, so
  `apps/mobile/src/polyfills.js` installs one; without it every count reads as
  plural.
- Markup inside a sentence uses `<Trans>` with named tags, never HTML in a
  string.

Moving existing text into the catalog must not change the English by a
character: the browser specs find elements by it, and passing unchanged is the
proof. Move a whole screen or cluster of neighboring labels together, add its
path to `TRANSLATED` in that client's `eslint.config.mjs`, and add every new
key to every language file in the same change. In a listed path, text written
straight into JSX, a visible prop, a toast or an alert is a lint error. The
rule cannot see text in a constant table or a helper's return value, so read
those by hand. For text that correctly stays English, disable the rule on that
line with the reason.

```sh
npm run i18n:untranslated                       # what is left, per directory
npm run i18n:untranslated -- apps/web/components/chat   # each finding in a path
npm run test -w packages/shared --
npm run lint -w apps/web -- && npm run lint -w apps/mobile --
npm run typecheck
E2E_PORT=4791 npm run test:e2e -w apps/web -- settings.spec.ts
```

The shared tests fail when a language is missing a key or has one English
lacks, drops a variable or tag, leaves a string empty, or copies more than a
few strings from English; the typecheck catches a mistyped key and a language
file of the wrong shape. Neither can judge a translation, so a new or changed
language needs a reader of it, and a check of the changed screens in that
language for clipped or overflowing text.

To add a language: add its tag to `SUPPORTED_LOCALES` and its own name to
`LOCALE_NATIVE_NAMES` in `locales.ts`, map its system tags in
`matchSystemLocale`, add the resource directory and register it in
`LOCALE_RESOURCES`, and extend the locale tests. A right-to-left language also
needs the layout work that has not been done.

On native clients, also change the language in Appearance and confirm the
screen updates at once and after a restart, and that "System" follows the
device language.

## Validation

Unit tests sit beside their code and browser tests in `apps/web/e2e`. Run the
focused ones for what changed, then widen: changes to `packages/agent-bridge`,
`packages/agent-runtime` or the connector also need those suites and
typechecks, the connector build, and the web and mobile checks that consume
them. The sections below list the focused checks for areas where they are not
obvious.

`E2E_PORT` sets the browser-test server's port; pick one no other local server
uses, since several worktrees may be running. Always set it: the default is
4717, the `npm run dev` port, and outside CI the specs reuse a server already
listening there, so they would run against the dev stack and its database. The
workspace terminal relay has
its own port; see [Workspace terminal validation](#workspace-terminal-validation).

### Which changes need a test

Every fix and feature needs proof that it works, written in the pull request:
the command that reproduced the bug, a temporary test, a run on a real machine,
or before and after captures. Whether a test is committed as well depends on
the change:

- **Always** where a mistake is costly: sign-in and permissions, secrets,
  stored data with its migrations, import and export, the contracts between the
  web app, the connector and the mobile app, agent turns and replies that could
  be lost or stuck, installs and updates, and sandbox isolation.
- **Always** for a bug someone reported: a test that fails without the fix.
- **Not needed** for wording, order, spacing and other appearance. The proof in
  the pull request is enough.
- **Otherwise** commit a test when it would catch a regression people could
  plausibly run into and that type checking, schemas, lint and the existing
  tests would miss. When unsure, commit it.

A test checks behaviour someone could observe. Leave out tests of what types or
schemas already guarantee, of how a mock was called, of how components are
wired together, and of static markup.

Where a test goes:

- **Extend before adding.** If a test file or a table of cases already covers
  the behaviour, add a case there. A new test file for one bug fix is rarely
  right.
- **Test at one layer.** Pick the lowest layer that fails without the change,
  and do not repeat the case in a route test, a browser spec and a mobile test.
  Code that web and mobile share is tested once, where it lives.
- **Browser specs are the expensive layer.** Each one drives pages against the
  built server and takes seconds where a unit test takes milliseconds. Add one
  only for a journey that needs the real server and a real browser together;
  logic that a component calls gets a unit test beside it.

Removing a test is allowed when a change makes it redundant, but the pull
request description names each removed test and says why. That a test fails is
not a reason.

In review, asking for a test means naming the regression it would catch and why
the existing checks would miss it.

### CI failures

Inspect the failed step first. A dependency-installation failure means the
tests did not run; diagnose the package source or runner network before
changing assertions or timeouts.

Web E2E runs in the official Playwright image
(`mcr.microsoft.com/playwright:v<version>-noble`), where Redis is
`redis:6379`. The image tag must match the Playwright version in
`package-lock.json`; update both together. The job's browser check fails with
the expected tag when they differ.

The job splits the spec files over four machines, `e2e (1)` to `e2e (4)`,
each with its own server and database. To run what one of them ran:

```sh
E2E_PORT=4791 npm run test:e2e -w apps/web -- --shard=2/4
```

Each machine uploads a `playwright-report-<shard>` artifact holding
`playwright-report/` and `test-results/`, including failure traces. Open it
with:

```sh
npx playwright show-report <artifact-directory>/playwright-report
```

A pull request that changes only documentation, the mobile, desktop, site or
CLI apps, or the speech, voice, sandbox and search images skips the specs; the
list is `SKIP` in the `changes` job of `.github/workflows/web-e2e.yml`. Pushes
to `main` run them in full.

### Checks a merge needs

`main` takes a pull request only when two checks have passed:
`validate-required` and `e2e-required`. Each is the last job of its workflow
and stands for the others: `validate-required` passes when every Validate job
passed, and `e2e-required` when every Web E2E machine passed or the specs were
skipped. The rule names these two rather than the jobs behind them, so adding
or splitting a job does not change it.

- A new job in either workflow goes in that job's `needs`;
  `.github/scripts/required-checks.test.mjs` fails when one is missing.
- Neither workflow may take a `paths` or `paths-ignore` filter on
  `pull_request`. A filtered workflow does not start, its check never reports,
  and the pull request stays blocked. Skip work inside the workflow instead, as
  the `changes` job does.
- The desktop, connector, CLI, site and mobile-dependency workflows run only
  for the paths they name and are not part of the rule. Read their results
  before merging a change that touches those paths.
- Nobody can merge past the rule, and a direct push to `main` is refused for
  the same reason. If CI itself is broken, an administrator switches the rule
  off under the repository's Settings, Rules, and back on afterwards.

### Opt-in integration and live tests

These tests are skipped unless their variable is set. They use real models,
provider CLIs, SSH hosts or paid APIs. Each works in its own disposable
workspace, session or database and leaves existing sessions, settings and
saved models alone. A `_COMMAND` variable (`CLAUDE_COMMAND`, `CODEX_COMMAND`,
`OMP_COMMAND`, `PI_COMMAND`, `OPENCODE_COMMAND`, `HERMES_COMMAND`) overrides
the provider executable.

| Enable with | Test | Needs |
| --- | --- | --- |
| `OPENROUTER_LIVE_API_KEY` | `apps/web/lib/images/openrouter-images.live.test.ts` | An OpenRouter key; each run buys one image, about two cents with the default `OPENROUTER_LIVE_IMAGE_MODEL` |
| `THINKING_LIVE_URL` | `apps/web/lib/providers/server/thinking.live.test.ts` | A local model; see [Local thinking controls](#local-thinking-controls) |
| `ATTACHMENT_READING_LIVE_URL` | e2e `attachment-reading.spec.ts` | A tool-calling model's `/v1` endpoint |
| `DOCUMENTS_LIVE_URL` | e2e `documents.spec.ts` | A tool-calling model's `/v1` endpoint |
| `CODE_EXECUTION_LIVE_URL` | e2e `code-execution.spec.ts` | A tool-calling model and a real sandbox; see [Code execution validation](#code-execution-validation) |
| `CONTINUATION_LIVE_URL` | e2e `continuation.spec.ts` | A vLLM `/v1` endpoint |
| `CHAT_QUEUE_LIVE_URL` | e2e `chat-queue.spec.ts` | A vLLM `/v1` endpoint |
| `VOICE_LIVE_TEST=1` | e2e `voice-live.spec.ts`, `voice-model-live.spec.ts` | The CPU speech stack; see [Realtime voice](#realtime-voice) |
| `WINDOWS_SSH_ALIAS` | `apps/connector/src/windows-ssh.integration.test.ts` | A Windows SSH host; see [Windows SSH validation](#windows-ssh-validation) |
| `REWIND_SSH_ALIASES` | `apps/connector/src/rewind-ssh.integration.test.ts` | Comma-separated SSH aliases with Claude, Codex, OMP and OpenCode installed and signed in; sends real prompts |
| `REWIND_PROVIDERS` | `packages/agent-runtime/src/runtime/rewind.integration.test.ts` | Comma-separated provider IDs, installed and signed in; sends real prompts |
| `RUN_CLAUDE_REWIND_INTEGRATION=1` | `apps/connector/src/claude-rewind.integration.test.ts` | An absolute `CLAUDE_COMMAND`; add `CLAUDE_REWIND_SSH_ALIAS` for a remote host. Synthetic history, no model requests |
| `RUN_CLAUDE_CONTEXT_INTEGRATION=1` | `apps/connector/src/claude-context.integration.test.ts` | Claude credentials; leaves its small test session in Claude's history. `CLAUDE_CONTEXT_MODEL` picks the model |
| `RUN_CLAUDE_BACKGROUND_INTEGRATION=1` | `packages/agent-runtime/src/claude/background.integration.test.ts` | Claude credentials. `CLAUDE_BACKGROUND_MODEL` picks the model |
| `RUN_ATTENTION_INTEGRATION=claude,codex,omp` | `packages/agent-runtime/src/runtime/attention.integration.test.ts` | Each listed provider's credentials. `ATTENTION_INTEGRATION_LOG` records every status change |
| `RUN_OMP_INTEGRATION=1` | `packages/agent-runtime/src/omp/integration.test.ts` | An installed OMP with a model configured; no model turns |
| `RUN_OMP_COMPACTION_INTEGRATION=1` | `omp/integration.test.ts`, `omp/compaction-queue.integration.test.ts` | OMP credentials |
| `RUN_OMP_TODO_INTEGRATION=1` | `packages/agent-runtime/src/omp/todos.integration.test.ts` | OMP credentials. `OMP_MODEL` picks the model |
| `RUN_OMP_BACKGROUND_INTEGRATION=1` | `packages/agent-runtime/src/omp/background.integration.test.ts` | An installed OMP; uses a loopback model, no credentials |
| `RUN_OMP_MOVED_SESSION_INTEGRATION=1` | `packages/agent-runtime/src/omp/moved-session.integration.test.ts` | OMP 18.13 or later and credentials |
| `RUN_PI_INTEGRATION=1` | `packages/agent-runtime/src/pi/probe.integration.test.ts` | An installed Pi; its requests go to a local recorder |
| `RUN_OPENCODE_INTEGRATION=1` | `packages/agent-runtime/src/opencode/*.integration.test.ts`, `opencode/integration.test.ts` | An installed OpenCode 1 or 2; no model requests. Run after changing the session list call or a pinned OpenCode client |
| `RUN_OPENCODE_LIFECYCLE_INTEGRATION=1` | `apps/connector/src/opencode-lifecycle.integration.test.ts` | An installed OpenCode. `OPENCODE_SSH_ALIASES` adds SSH hosts, each with `opencode` in its login environment |
| `RUN_HERMES_INTEGRATION=1` | `apps/connector/src/hermes.integration.test.ts` | Hermes credentials. `HERMES_SSH_ALIAS` runs it over SSH |

Run the e2e ones as `E2E_PORT=4791 npm run test:e2e -w apps/web -- <spec>`
and the rest as `npm run test -w <workspace> -- <file>`. Hermes pins
`@agentclientprotocol/sdk` because Hermes implements its ACP model catalog and
`session/set_model`; an SDK upgrade must check both against the supported
Hermes release.

OpenCode 1 and 2 share the `opencode` command but not the server API. The
runtime pins `@opencode-ai/sdk` for OpenCode 1 and `@opencode/client` for
OpenCode 2, and picks one from `opencode --version` each time it starts a host's
server. After changing either, run both OpenCode suites twice, with an
OpenCode 1 and an OpenCode 2 `OPENCODE_COMMAND`.

## Server features

### Identity provider sign-in validation

`lib/auth/oidc.ts` reads the operator's OpenID Connect provider from the
environment at startup ([variables](deploy.md#sign-in-with-an-identity-provider)).
Desktop and mobile cannot receive the provider's redirect, so they sign in
through the system browser and trade a one-time code for a session, as
`packages/shared/src/sign-in.ts` describes. When changing that flow, keep:

- Finish accepts only a session newer than the request, and signs the browser
  out again unless it was signed in before the app's sign-in began.
- A code works once, for two minutes, and a wrong secret spends it.
- Only a desktop loopback port or `overtchat://login` is accepted as the
  return address.
- Requests and codes are stored by hash (`lib/db/nativeSignIn.ts`).

```sh
npm run test -w apps/web -- lib/auth/oidc.test.ts lib/auth/native-sign-in.test.ts
npm run test -w apps/desktop --
npm run test -w apps/mobile -- src/lib/auth/providerSignIn.test.ts
E2E_PORT=4791 npm run test:e2e -w apps/web -- sign-in-methods.spec.ts
```

`oidc.test.ts` drives the real auth handler against an in-process provider.
For a change to the flow or a Better Auth upgrade, also sign in through a real
provider. Keycloak starts with a ready realm:

```sh
docker run --rm -p 127.0.0.1:8081:8081 \
  -e KC_BOOTSTRAP_ADMIN_USERNAME=admin -e KC_BOOTSTRAP_ADMIN_PASSWORD=admin \
  -e KC_HOSTNAME=http://localhost:8081 \
  -v "$PWD/apps/web/lib/auth/fixtures/keycloak-realm.json:/opt/keycloak/data/import/realm.json:ro" \
  quay.io/keycloak/keycloak:26.4 start-dev --import-realm --http-port 8081

OIDC_ISSUER_URL=http://localhost:8081/realms/overtchat OIDC_CLIENT_ID=overtchat \
  OIDC_CLIENT_SECRET=overtchat-development-secret OIDC_PROVIDER_NAME=Keycloak \
  npm run dev:web
```

The realm's client redirects to `http://localhost:4717`; change `redirectUris`
in the file for another port. Its users are `admin` (`admin@example.com`) and
`newcomer` (`newcomer@example.com`), both with the password
`development-password`. Give the OvertChat administrator the first address to
see an account matched by email; `newcomer` is refused until
`OIDC_AUTO_CREATE_USERS=true` or an administrator adds that address. Repeat
with `OIDC_DISABLE_PASSWORD_LOGIN=true`: a browser without a session goes
straight to the provider, Back must not return to the login page, and after
**Log out** the login page stays with only the provider button, also after a
reload.

From `npm run dev:desktop`, **Continue with Keycloak** must open the default
browser, end on "You're signed in", and stay signed in after a restart. On a
phone or emulator the provider must be reachable at the issuer address, so use
a LAN or tunnel address for both the server and the provider instead of
`localhost`. The system browser session is a native module: build the app
again rather than reloading an older build.

### Chat attachment reading validation

Each message inlines its documents up to a budget derived only from the model,
and `read_file`/`search_files` read the rest; see `apps/web/AGENTS.md`.

```sh
npm run test -w apps/web -- lib/chat/chat-files.test.ts lib/chat/document-text.test.ts lib/chat/file-tools.test.ts lib/db/uploads-inline.test.ts app/api/chat/route.test.ts
npm run test -w apps/mobile -- src/components/chat/ChainOfThought.test.tsx
E2E_PORT=4791 npm run test:e2e -w apps/web -- attachment-reading.spec.ts
```

Set `ATTACHMENT_READING_LIVE_URL` to include a live tool-calling model, which
must find a fact beyond the included prefix. On Android and iOS, expand a
message's activity and check the file read and search steps.

### Model-created documents validation

```sh
npm run test -w apps/web -- lib/documents app/api/documents lib/chat/request.test.ts lib/search/extract.test.ts lib/sharing.test.ts app/api/chat/route.test.ts
npm run test -w apps/mobile -- src/components/chat/DocumentViewer.test.tsx
E2E_PORT=4791 npm run test:e2e -w apps/web -- documents.spec.ts
```

Set `DOCUMENTS_LIVE_URL` to include a live tool-calling model. On Android and
iOS, open each document type, step through versions, and check the share
sheet, saving, and links in an HTML document.

### Code sandbox validation

`sandbox/` builds the optional code execution image in two tiers, `slim` and
`full`; see `sandbox/AGENTS.md` for the isolation invariants. Build a tier and
run its tests with the production container settings:

```sh
docker build --target slim --tag overtchat-sandbox-test sandbox
docker run --rm --init --read-only --tmpfs /runs:size=512m,mode=0711 --tmpfs /tmp:size=64m \
  --cap-drop ALL --cap-add SETUID --cap-add SETGID --cap-add CHOWN \
  --cap-add DAC_OVERRIDE --cap-add FOWNER --cap-add KILL \
  --security-opt no-new-privileges:true --pids-limit 512 \
  -v "$PWD/sandbox:/tests:ro" overtchat-sandbox-test \
  python -B -W error::ResourceWarning -m unittest discover -s /tests -p 'test_*.py'
```

Repeat with `--target full`, which also runs the conversion and OCR test.
Without the listed capabilities the server fails closed: `/healthz` returns
503 with the reason. To try the Compose service, run `docker compose --profile
sandbox up -d --build sandbox`, then call it from a container on the internal
`sandbox` network, for example `curl http://sandbox:8080/healthz`.

### Code execution validation

```sh
npm run test -w apps/web -- lib/sandbox lib/chat/chat-files.test.ts lib/db/uploads-inline.test.ts lib/chat/parts.test.ts lib/chat/request.test.ts lib/sharing.test.ts lib/db/library.test.ts app/api/capabilities app/api/chat/route.test.ts
npm run test -w apps/mobile -- src/components/chat/ChainOfThought.test.tsx src/components/chat/CodeExecutionFiles.test.tsx
E2E_PORT=4791 npm run test:e2e -w apps/web -- code-execution.spec.ts
```

The browser tests start a stand-in sandbox on port `E2E_PORT` + 2000. To use a
real sandbox, publish one and point the test server at it; with
`CODE_EXECUTION_LIVE_URL` a live model also totals a CSV column with a chart,
blurs half of an image, and writes a Word file:

```sh
docker run -d --name overtchat-sandbox-e2e --init --read-only \
  --tmpfs /runs:size=2g,mode=0711 --tmpfs /tmp:size=256m \
  --cap-drop ALL --cap-add SETUID --cap-add SETGID --cap-add CHOWN \
  --cap-add DAC_OVERRIDE --cap-add FOWNER --cap-add KILL \
  --security-opt no-new-privileges:true --pids-limit 512 \
  -e SANDBOX_TOKEN=e2e-sandbox-token -p 127.0.0.1:4794:8080 overtchat-sandbox-test
SANDBOX_URL=http://127.0.0.1:4794 CODE_EXECUTION_LIVE_URL=http://127.0.0.1:8000/v1 \
  E2E_PORT=4791 npm run test:e2e -w apps/web -- code-execution.spec.ts
```

On Android and iOS, ask for a chart and a spreadsheet, then expand the run,
open the chart, and save both files.

### Gmail and Google Calendar

The browser tests answer for Google, Gmail and Calendar from a local stand-in,
which the e2e server reaches through `OVERTCHAT_E2E_GOOGLE_ORIGIN`:

```sh
npm run test -w apps/web -- lib/integrations lib/db/integrations.test.ts app/api/integration-oauth-clients app/api/chat/route.test.ts
npm run test -w apps/mobile -- src/components/chat/ChainOfThought.test.tsx
E2E_PORT=4791 npm run test:e2e -w apps/web -- gmail-connector.spec.ts gmail-tools.spec.ts calendar-tools.spec.ts
```

Changes to the sign-in need one pass against Google with a real client,
following [Gmail and Google Calendar](deploy.md#gmail-and-google-calendar):
connect, reload, disconnect, and confirm the grant disappears from the Google
account's third-party access page. Connect one connector, add the other with
**Add**, and confirm both still work; confirm an account missing from the test
users is stopped on Google's page.

Changes to the Gmail tools need a real mailbox: search with an operator such as
`newer_than:7d`, read an HTML-only message and a PDF attachment, open a saved
reply draft in Gmail to check its thread, recipient and encoding, archive,
label and trash a thread, and press **Send** on a draft addressed to yourself
to confirm it arrives once. Changes to the calendar tools need a real calendar:
list a day with a timed, an all-day and a repeating event, add an event with a
guest and check it on both calendars, move it, and delete it, from a browser in
a different time zone when the change touches times.

### Scheduled tasks

```sh
npm run test -w packages/shared --
npm run test -w apps/web -- lib/scheduled-tasks lib/db/scheduledTasks.test.ts app/api/scheduled-tasks app/api/chat/route.test.ts lib/chat/request.test.ts lib/notifications/chat.test.ts lib/streams lib/db/chatTurns.test.ts app/api/capabilities/route.test.ts
E2E_PORT=4791 npm run test:e2e -w apps/web -- scheduled-tasks.spec.ts
```

The spec runs against the standalone build. It also stops a run in progress,
which is the check that the startup code and the routes
share state (`globalThis`, since the standalone build bundles them apart).

To watch a real model use the skill, point a model configuration at a local
OpenAI-compatible server, start the development stack with
`OVERTCHAT_SCHEDULED_TASKS_TICK_MS=2000`, and ask a chat for a reminder. Make a
task due without waiting for its time with:

```sh
sqlite3 "$DATABASE_URL" "UPDATE scheduled_tasks SET next_run_at = (unixepoch() - 1) * 1000 WHERE name = 'Morning news'"
```

### Chat compaction

```sh
npm run test -w apps/web -- lib/chat/compaction.test.ts app/api/chat/route.test.ts lib/db/chatTurns.test.ts
E2E_PORT=4791 npm run test:e2e -w apps/web -- compaction.spec.ts
```

For a live check, copy a local model config with tool calling disabled and
import a synthetic transcript larger than its input budget, with known facts
near the beginning. Ask for those facts, confirm a checkpoint, and keep going
to trigger another. Also try an 8k context override, an edit before the
checkpoint (which must not reuse the old summary), `/compact` below the
threshold, and failed or cancelled compactions, which save no checkpoint. On a
device, also check Stop during summarization.

### Local thinking controls

```sh
npm run test -w apps/web -- lib/model-config lib/providers/server lib/db/modelConfigs.test.ts app/api/chat/route.test.ts
E2E_PORT=4791 npm run test:e2e -w apps/web -- model-thinking.spec.ts composer-model-picker.spec.ts
```

To send one small generation per level to a running model:

```sh
THINKING_LIVE_URL=http://localhost:8000/v1 \
THINKING_LIVE_PROVIDER=custom \
THINKING_LIVE_REQUESTS='{"low":{"reasoning_effort":25},"high":{"reasoning_effort":100}}' \
THINKING_LIVE_DEFAULT=high \
npm run test -w apps/web -- lib/providers/server/thinking.live.test.ts
```

`THINKING_LIVE_PROVIDER` defaults to `vllm` and `THINKING_LIVE_REQUESTS` to the
`enable_thinking` preset. `THINKING_LIVE_MODEL` picks a model other than the
first listed, `THINKING_LIVE_API_KEY` supplies a key, and `THINKING_LIVE_REPORT`
writes a JSON report without credentials or transcripts. For vLLM and
llama.cpp, the test first requires the template check to report distinct levels.

### Model request headers

```sh
npm run test -w apps/web -- lib/model-config lib/providers/server lib/db/modelConfigs.test.ts app/api/model-configs
E2E_PORT=4791 npm run test:e2e -w apps/web -- model-request-headers.spec.ts
```

To check a real gateway without an account, add a custom model for
`https://opencode.ai/inference/go/v1` with any API key: **Test connection**
reports a missing `x-opencode-session` header until the model has that header
set to `{{CHAT_ID}}`, and an invalid credential afterwards.

### Image models

```sh
npm run test -w apps/web -- lib/images lib/model-config/schema.test.ts lib/providers/server/registry.test.ts lib/db/modelConfigs.test.ts app/api/capabilities app/api/model-configs/image-default
E2E_PORT=4791 npm run test:e2e -w apps/web -- image-generation.spec.ts
```

Several image models can be enabled. The browser spec covers picking one in a
chat, the default the other chats use, and what is left when one is switched
off; after changing how a model is chosen, run it rather than the unit tests
alone.

The tests use local HTTP fixtures, including a strict request contract based on
[Halogen's documented image API](https://github.com/peonist-ai/halogen-flash-server/blob/main/docs/NPU.md#images);
smoke-test a real backend before claiming compatibility with it. The backend
contract for operators is in [Custom image backends](deploy.md#custom-image-backends).
Set `OPENROUTER_LIVE_API_KEY` to exercise OpenRouter's real image endpoint.

### Other chat features

```sh
# Sharing: also reaches the host's non-loopback IPv4 address and runs a local
# HTTPS proxy with an OpenSSL certificate under a Cloud-style hostname.
npm run test -w apps/web -- lib/db/chatShares.test.ts lib/sharing.test.ts lib/share-rate-limit.test.ts lib/share-url.test.ts lib/db/uploads.test.ts
npm run test -w apps/mobile -- src/components/chat/ShareChatModal.test.tsx
E2E_PORT=4791 npm run test:e2e -w apps/web -- chat-sharing.spec.ts attachment-security.spec.ts openui.spec.ts image-generation.spec.ts

# Project files
npm run test -w apps/web -- lib/db/project-files.test.ts "app/api/projects/[id]/files" lib/chat/project-prompt.test.ts lib/chat/chat-files.test.ts lib/db/library.test.ts app/api/chat/route.test.ts
E2E_PORT=4791 npm run test:e2e -w apps/web -- project-files.spec.ts project-home.spec.ts

# Continue response
npm run test -w apps/web -- lib/chat/continuation.test.ts lib/chat/request.test.ts lib/chat/history.test.ts lib/search/extract.test.ts lib/db/chatTurns.test.ts lib/providers/server/registry.test.ts app/api/chat/route.test.ts
E2E_PORT=4791 npm run test:e2e -w apps/web -- continuation.spec.ts

# Message queue
npm run test -w apps/web -- lib/chat/chat-queue.test.ts lib/chat/chat-generation.test.ts lib/chat/useChatGenerationRecovery.test.tsx lib/chat/history.test.ts app/api/chat/route.test.ts
E2E_PORT=4791 npm run test:e2e -w apps/web -- chat-queue.spec.ts composer-drafts.spec.ts continuation.spec.ts stream-resumption.spec.ts

# Chat pinning
npm run test -w apps/web -- lib/db/chats.test.ts 'app/api/chats/[id]/route.test.ts' app/api/capabilities/route.test.ts
npm run test -w apps/mobile -- src/components/drawer/ChatRowMenu.test.tsx
E2E_PORT=4791 npm run test:e2e -w apps/web -- chat-pinning.spec.ts sidebar.spec.ts voice.spec.ts stream-resumption.spec.ts
```

### Appearance

Palettes originate in `packages/shared/src/theme/tokens.ts`; regenerate the
committed outputs after palette changes and run the affected shared, web,
desktop, mobile, and site checks:

```sh
npm run theme:generate -w packages/shared --
npm run test -w packages/shared --
E2E_PORT=4791 npm run test:e2e -w apps/web -- settings.spec.ts
```

Validate splash behavior with a release build, since Expo development clients
do not reproduce all native splash properties.

### Interactive UI validation

The `@openuidev/*` packages are pinned exactly because their spec, parser, and
generated prompt change between releases. When upgrading OpenUI, bump the pins
together, regenerate and commit the component spec, then check parser and
renderer compatibility:

```sh
npm run openui:generate -w apps/web
npm run openui:check -w apps/web
npm run test -w apps/web -- lib/openui lib/import app/api/chat/route.test.ts
E2E_PORT=4791 npm run test:e2e -w apps/web -- openui.spec.ts openui-recovery.spec.ts
npm run typecheck -w apps/web
npm run typecheck -w apps/mobile
npm run build -w apps/desktop
```

Mobile renders cards in a WebView served from `/openui/index.html`, which
`predev` and `prebuild` generate; standalone/Docker packaging must include
`public/`. After renderer changes, rebuild those assets and reload the mobile
card. Changes to `react-native-webview` require rebuilding the native
development client.

Browser coverage does not validate native WebView loading or gestures. On an
installed Android and iOS client, submit a form, reload the chat, open links,
change theme, open an older card from **Show interactive view**, and scroll a
tall card. On Android, a card taller than the WebView cap (60% of the window,
up to 1,200 points) must show its last row above the composer, reachable with
the keyboard open.

### Library benchmark

Run `npm run bench:library -w apps/web --` without competing builds or tests.
It uses a disposable database with production migrations and synthetic
histories, ignoring `DATABASE_URL`, and reports median and maximum query times
for 2,000–200,000 messages.

### README assets

See [README media](readme-media.md) for capture commands, shared fixtures,
and image review.

## Agents

### Connector journal validation

Persistence changes must preserve journal-before-ack ordering, command receipts,
and canonical timeline recovery. Run the connector tests, typecheck, lint, and
build, then the incident-scale qualification:

```sh
npm run test -w apps/connector --
npm run typecheck -w apps/connector --
npm run lint -w apps/connector --
npm run build -w apps/connector --
npm run test:journal-scale -w apps/connector
```

The scale check creates about 610 MB of disposable synthetic state and migrates
it with a 256 MiB Node heap limit. Build the packaged connector and check it
without contacting production:

```sh
npm run build:package -w apps/connector
# Substitute the host's platform/architecture (darwin/linux, amd64/arm64).
mkdir -p /tmp/overtchat-package-check
tar -xzf apps/connector/dist/release/overtchat-connector-darwin-arm64.tar.gz -C /tmp/overtchat-package-check
connector_package=/tmp/overtchat-package-check/overtchat-connector
npx esbuild apps/connector/src/test-support/journal-runtime-smoke.ts apps/connector/src/test-support/journal-crash-worker.ts \
  --bundle --platform=node --target=node22 --format=esm \
  --banner:js="import { createRequire as __overtchatCreateRequire } from 'node:module'; const require = __overtchatCreateRequire(import.meta.url);" \
  --out-extension:.js=.mjs --outdir="$connector_package/test"
"$connector_package/bin/node" .github/scripts/smoke-connector-journal.mjs \
  "$connector_package/overtchat-connector" "$connector_package/test/journal-crash-worker.mjs" "$connector_package/bin/node"
"$connector_package/bin/node" --max-old-space-size=256 "$connector_package/test/journal-runtime-smoke.mjs" --scale
E2E_PORT=4791 npm run test:e2e -w apps/web -- agent-runtime.spec.ts --grep 'drains an oversized connector backlog'
```

The packaged qualification uses the Node runtime shipped to users and requires
peak RSS below 1 GiB. The last command is also the transport regression: it
drains production-sized replies plus one event larger than 10 MiB through a
real connector journal, relay, SSE stream and UI. Operator backup and upgrade
recovery are documented in [Deploy](deploy.md).

### Connector install, link and update validation

A connector sets another machine up over SSH, keeps it linked, and upgrades it
by running the release installer there. Two variables, read by the connector
that does the work, point those runs at files you built instead of a published
release, so the whole path can be tried before anything is released:

| Variable | Effect |
| --- | --- |
| `OVERTCHAT_CONNECTOR_INSTALLER_FILE` | Path to `scripts/install-connector.sh` on the connector's own machine. It is sent over SSH to the machine being set up instead of being downloaded there. A connector updating itself runs the file directly. |
| `OVERTCHAT_CONNECTOR_RELEASE_DIRECTORY` | Directory on the machine being installed on that holds `connector-checksums.txt` and the connector archive for its platform. The installer copies from it instead of downloading. |

Build the archive with `npm run build:package -w apps/connector -- --target
linux-x64` (or `darwin-arm64`), copy the archive and its `.sha256` file, renamed
`connector-checksums.txt`, to a directory on the target machine, and start the
first connector from source with both variables set. For a connector installed by the installer
to update itself from local files, set both variables in its service
environment (`systemctl --user set-environment` on Linux).

Run the unit suites for `apps/connector` and `packages/agent-bridge`, the web
route and repository tests, and `connections.spec.ts`. Those cover the protocol,
record moves, and the screens, but not SSH itself: before release, set a real
Linux and a real macOS machine up over SSH, drop the SSH connection, upgrade
the linking connector, update a hand-installed connector from the machine list,
and remove the machine again.

To try a Windows machine as the connector that does the work, start the test
connector there from a scheduled task with a console host, as `service-install`
does (`conhost.exe --headless`). Started from a remote SSH session it has no
console, and every `ssh.exe` it launches runs the remote command but never
exits, so each step times out.

### Agent transcripts and turns

```sh
# Display transcript lifecycle, compaction markers, task progress
npm run test -w apps/connector -- src/transcript-lifecycle.test.ts src/timeline.test.ts src/daemon.test.ts
npm run test -w packages/agent-runtime -- src/pi/todos.test.ts
npm run test -w apps/web -- lib/agents/presentation.test.ts
E2E_PORT=4791 npm run test:e2e -w apps/web -- agent-runtime.spec.ts --grep 'keeps OMP history stable'

# OMP and Claude turns, background work, subagents, context meter
npm run test -w packages/agent-runtime -- src/providers/omp.test.ts src/runtime/omp-lifecycle.test.ts
npm run test -w packages/agent-runtime -- src/claude/client.test.ts src/claude/sessions.test.ts src/claude/models.test.ts src/providers/claude.test.ts
E2E_PORT=4791 npm run test:e2e -w apps/web -- agent-runtime.spec.ts --grep 'ends OMP turns'
E2E_PORT=4791 npm run test:e2e -w apps/web -- agent-runtime.spec.ts --grep 'agent context meter stays visible'

# Hermes (ACP)
npm run test -w packages/agent-runtime -- src/acp/client.test.ts
```

The browser regressions use a deterministic provider process with the real
connector, relay and UI. The installed-provider checks are in
[Opt-in integration and live tests](#opt-in-integration-and-live-tests).

### Agent attention and alerts

```sh
npm run test -w packages/agent-runtime -- src/runtime/attention.test.ts src/runtime/registry.test.ts
npm run test -w apps/web -- lib/notifications app/api/agent-presence
E2E_PORT=4791 npm run test:e2e -w apps/web -- agent-attention.spec.ts agent-notifications.spec.ts chat-reply-alerts.spec.ts
```

A headless browser reports notifications as blocked whatever it was granted,
so these specs give the page their own `Notification`.
`agent-notifications.spec.ts` also records no trace, because trace snapshots
count as using the page, which lets it play sound; for the same reason the page
reports what it showed and played itself, since `page.evaluate` counts as using
it too. Do the same in any new spec that checks blocked sound.

macOS refuses notifications outright ("Notifications are not allowed for this
application") for an ad-hoc signed build such as `package:mac` makes, and for
a build run from `/tmp`. To check the desktop app's permission prompt, sign the
packaged app with a real identity and a bundle identifier of its own (macOS
asks once per identifier), put it in an Applications folder, and start it with
`ELECTRON_DEBUG_NOTIFICATIONS=1 ELECTRON_ENABLE_LOGGING=1`: a refusal is logged
at once, and a request put to the owner adds the app to System Settings →
Notifications within seconds of launch. Electron does not report the owner's
answer, so after a refusal the app's alert switch stays on while nothing is
shown.

### Workspace terminal validation

Terminals use xterm.js in the web/desktop UI, an authenticated WebSocket relay
in the server, and connector-owned `node-pty` PTYs. Test the packaged runtime
and its native module as well as source development. The browser test edits a
file with `vi`, so install it where it is missing (the Playwright image lacks
it).

```sh
npm run test -w apps/connector
npm run test -w packages/agent-bridge
E2E_PORT=4919 OVERTCHAT_TERMINAL_RELAY_PORT=14919 \
  npm run test:e2e -w apps/web -- agent-runtime.spec.ts --grep 'workspace terminal streams'
npm run build -w apps/desktop
OVERTCHAT_TERMINAL_DESKTOP_E2E=1 E2E_PORT=4919 OVERTCHAT_TERMINAL_RELAY_PORT=14919 \
  npm run test:e2e -w apps/web -- agent-runtime.spec.ts --grep 'workspace terminal streams'
# Build/extract connector_package as in the connector journal checks above.
env PATH=/usr/bin:/bin SHELL=/bin/sh "$connector_package/overtchat-connector" terminal-smoke --output-bytes 16777216
npx esbuild apps/connector/scripts/transport-fixture.mjs \
  --bundle --platform=node --target=node22 --format=esm --external:node-pty --external:node-pty/* \
  --banner:js="import { createRequire as __overtchatCreateRequire } from 'node:module'; const require = __overtchatCreateRequire(import.meta.url);" \
  --outfile="$connector_package/test/transport-fixture.mjs"
OVERTCHAT_TERMINAL_CONNECTOR_PACKAGE="$connector_package" \
  E2E_PORT=4919 OVERTCHAT_TERMINAL_RELAY_PORT=14919 \
  npm run test:e2e -w apps/web -- agent-runtime.spec.ts --grep 'workspace terminal streams'
```

The relay port (default 14717) is captured at build time alongside the Next.js
rewrite. Set `OVERTCHAT_TERMINAL_RELAY_PORT` before both build and startup when
running several local servers; changing it after a build does not move the
relay. Do not expose this loopback port publicly. The desktop variant uses a
disposable Electron profile. The spec's input-latency samples carry a broad
500 ms p95 assertion; read the JSON attachment for actual timings.

Before release, also test local and SSH interactive programs, Ctrl-C, Unicode
paste, copy/selection, panel resizing, concurrent views, long-running output and
reconnects, and run the [Windows SSH checks](#windows-ssh-validation) for
Windows workspace targets. Report real SSH/network timings separately from
local rendering latency.

### Workspace file preview validation

```sh
npm run test -w packages/agent-runtime -- src/runtime/workspace-files.test.ts
npm run test -w packages/agent-bridge -- src/protocol.test.ts
npm run test -w apps/connector -- src/daemon.test.ts
npm run test -w apps/web -- lib/agents/workspaceFilePreview.test.ts 'app/api/agent-workspaces/[id]/file'
E2E_PORT=4791 npm run test:e2e -w apps/web -- agent-runtime.spec.ts --grep 'shows durable turn activity'
```

The runtime test runs the real host script against temporary repositories; the
browser test mocks the server's file routes. Before release, open an image, a
changed file and a deleted file on a real SSH host and a Windows target, and
open a changed file against a connector without `workspace-files-v2`: the pane
must offer the file's contents instead.

### Workspace comparison validation

A workspace's changes can be compared against its base branch
(`workspace-changes-v1`): Git status carries the base and its totals,
`list_workspace_changes` lists the files, and a file diff takes `compare`.

```sh
npm run test -w packages/agent-runtime -- src/runtime/git-base.test.ts src/runtime/git.test.ts src/runtime/git-worktrees.test.ts
npm run test -w packages/agent-bridge -- src/protocol.test.ts
npm run test -w apps/connector -- src/daemon.test.ts
npm run test -w apps/web -- changes/route file-diff/route lib/agents/workspaceChangeTotals
npm run test:e2e -w apps/web -- agent-runtime.spec.ts -g "compares a workspace"
```

The web client compares only where the status names a base; with an earlier
connector its Changes list, header and sidebar count uncommitted work as before.

`git-base.test.ts` runs the real host scripts against temporary repositories:
a branch ahead of a base that has moved on, a workspace below its repository's
root, a repository with no remote, one with no commit, and each way the base is
chosen. Before release, compare the totals against `git diff --shortstat
$(git merge-base <base> HEAD)` in a real worktree on Linux, macOS and Windows.

### Windows SSH validation

The Windows suite runs through a real SSH alias and creates isolated temporary
directories on both machines. Install Node.js 22, Git for Windows, and an
authenticated Oh My Pi CLI on the target. Set the optional Node override when
Node is not on the SSH PATH:

```sh
WINDOWS_SSH_ALIAS=gaming-pc \
OVERTCHAT_SSH_NODE_PATHS='{"gaming-pc":"C:\\Program Files\\nodejs\\node.exe"}' \
npm run test -w apps/connector -- src/windows-ssh.integration.test.ts
```

- `-t 'Windows.*terminal'` runs only the terminal checks.
- `WINDOWS_SSH_GIT_DIR`, the remote directory containing `git.exe`, enables the
  native Git status test.
- `WINDOWS_SSH_PROMPT=1` adds a small real model turn with the target's
  credentials; `WINDOWS_SSH_PROVIDER` picks the provider (default `omp`).
- `OVERTCHAT_TERMINAL_WINDOWS_SSH_ALIAS` and `OVERTCHAT_TERMINAL_WINDOWS_CWD`
  (an existing directory) run the workspace-terminal browser test against the
  Windows host.

Run against an ordinary `cmd.exe` SSH host and a host with PowerShell as its
default shell before expanding the supported Windows matrix.

## Speech and voice

Speech failures reach clients as a stable `code`; see
`packages/shared/src/errors.ts` and `packages/AGENTS.md`.

```sh
npm run test -w apps/web -- lib/errors.test.ts lib/speech/proxy.test.ts
npm run test -w apps/mobile --
E2E_PORT=4791 npm run test:e2e -w apps/web -- error-feedback.spec.ts speech-services.spec.ts voice.spec.ts
```

`speech/stt/` contains CPU/CUDA STT containers; `speech/apple/` contains native
Kokoro/PyTorch MPS and Parakeet/MLX inference. Container TTS uses upstream Kokoro
images. Realtime orchestration remains in `voice/`. Build STT with
`docker compose --profile stt build stt-cpu` or
`docker compose --profile stt-gpu build stt-gpu`.

### Realtime voice

Run the focused regressions and build and test the pinned engine image:

```sh
npm run test -w apps/web -- lib/voice lib/speech/proxy.test.ts app/api/voice app/api/internal/voice lib/db/voiceSessions.test.ts lib/db/chatTurns.test.ts lib/chat/response-style.test.ts app/api/chat/route.test.ts components/chat/RealtimeVoiceSession.test.ts
docker compose -f voice/compose.test.yml build voice
docker run --rm --entrypoint python -v "$PWD/voice:/tests:ro" -w /tests overtchat-voice:test -B -m unittest discover -s /tests -p 'test_*.py'
```

`RealtimeVoiceSession.test.ts` runs startup under React Strict Mode, which
production-build browser tests do not exercise; run it when changing session
startup or cleanup.

The opt-in browser test uses real CPU Parakeet and Kokoro, a controlled text
provider, and the app's real authorization and persistence routes, in the
normal isolated E2E database. Start the speech services first; the test starts
the voice engine once the app is ready:

```sh
docker compose -f voice/compose.test.yml up -d stt tts
VOICE_LIVE_TEST=1 VOICE_URL=http://127.0.0.1:18765 \
  VOICE_SHARED_SECRET=voice-integration-test-secret \
  OVERTCHAT_INSTALLED_CAPABILITIES=voice,stt,tts E2E_PORT=4791 \
  npm run test:e2e -w apps/web -- voice-live.spec.ts
docker compose -f voice/compose.test.yml down
```

For a real-model run, add `VOICE_LIVE_MODEL_URL=http://<vllm-host>:8000/v1`
(and optionally `VOICE_LIVE_MODEL`) and run `voice-model-live.spec.ts`. It
attaches provider-reported usage and timing; cache hits are observed, not
required. Set `VOICE_LIVE_EXTERNAL=1` to reuse a voice worker already running
at `VOICE_URL`, which must use the same `VOICE_SHARED_SECRET` and an
`OVERTCHAT_VOICE_APP_URL` pointing at the E2E app. Only these test containers
expose speech ports, bound to loopback; managed deployments keep
`OVERTCHAT_VOICE_APP_URL=http://app:4717`.

### Apple speech

After changing the server or lockfile, regenerate the payload embedded in the
CLI; no runtime checkout or separate speech release artifact is required:

```sh
npm run speech:bundle
npm run speech:check
npm run test -w apps/cli --
npm run test -w apps/web -- lib/speech/proxy.test.ts
python3 -m venv /tmp/overtchat-speech-tests
/tmp/overtchat-speech-tests/bin/pip install -r speech/apple/requirements-test.txt
/tmp/overtchat-speech-tests/bin/python -m unittest discover -s speech/apple -p 'test_*.py'
```

The Python tests use fake inference and real FFmpeg, including an M4A seeking
regression. Regenerate dependencies on an Apple Silicon Mac using uv 0.12.18:

```sh
MACOSX_DEPLOYMENT_TARGET=14.0 uv pip compile speech/apple/requirements.in \
  --python-version 3.12 --python-platform aarch64-apple-darwin \
  --generate-hashes --output-file speech/apple/requirements.lock
npm run speech:bundle
```

On an isolated, logged-in Apple Silicon Mac, run `speech/apple/smoke.py` with
the managed runtime's Python and its private `service.json` path. Use
`--fixture spoken.wav` for an independent recording containing "the quick brown
fox". Never print or commit the service token. Verify Docker connectivity,
long recordings, setup/update recovery, CPU switching, and restart at login.
Linux tests cover transport/codecs; physical Mac tests cover inference.

## Mobile validation

Run the mobile typecheck and tests; shared contracts also need the affected
shared and web checks. Cover API validation and permissions with automated
tests and keep native smoke tests short. Use disposable records for mutation
checks and restore any changed preferences. File workflow changes need a small
import/export fixture, including picker cancellation.

```sh
npm run typecheck -w apps/mobile --
npm run test -w apps/mobile --
```

To validate both native bundles without publishing, run from `apps/mobile`:

```sh
npx expo export --platform android --platform ios --output-dir /tmp/overtchat-mobile-export
```

Native Android builds require a locally installed JDK 17 and the Android SDK.
Set `JAVA_HOME` to JDK 17 before prebuilding/building (on macOS,
`export JAVA_HOME=$(/usr/libexec/java_home -v 17)`). Keep Expo's generated
Gradle wrapper version: without JDK 17, the React Native toolchain triggers a
Foojay downloader that is incompatible with Gradle 9, and downgrading the
ignored wrapper only hides the missing prerequisite. The
[mobile release workflow](../.github/workflows/mobile-eas.yml) installs JDK 17
explicitly; [release.md](release.md#mobile-release) owns production build
validation. Use an existing development client unless native modules change.

On Android and iOS, smoke-test what changed, plus keyboard clearance, back
gestures, background and network recovery, and edge-only drawer swipes. For
agent changes, also check session creation/resume, switching between web and
mobile, approvals and questions, and that a streaming transcript follows new
output at the bottom, holds still once scrolled up, and loads older history at
the top.

### Sharing into the mobile app

Android offers OvertChat in the share sheet through `expo-sharing`; a change
to its MIME types in `apps/mobile/app.json` or to
`apps/mobile/plugins/withAndroidShareIntents.js` needs a new native build.

```sh
npm run test -w apps/mobile -- src/lib/chat/sharedContent.test.ts src/lib/chat/useSharedContent.test.tsx src/androidShareIntentsPlugin.test.ts
adb shell am start -a android.intent.action.SEND -t text/plain \
  --es android.intent.extra.TEXT "https://example.com" -p com.overtchat.mobile
```

`adb` can send text this way, but not a file the app may read: share files
from the device's share sheet.

On Android, share one photo and several photos from the gallery, a PDF and a
`.txt` file from the files app, a link from the browser, text from a notes
app, and a photo with a caption. Each opens a new chat with the files
uploading and the text in the message box, and sends nothing. Repeat with the app closed, open on a chat,
open on a settings screen, and signed out, where the chat opens after sign-in.
A video or a HEIC photo is left out with a toast.

After a share that started the app, send it to the background, end its process
(`adb shell am kill com.overtchat.mobile`) and reopen it from the launcher and
from Recents: the share must not open again.

### Mobile realtime voice

`packages/voice-client` owns the shared realtime protocol; each app supplies
audio and transport adapters. The local Expo module in
`apps/mobile/modules/two-way-audio` captures and plays mono 24 kHz PCM16 with
native voice processing. Rebuild the native app after changing it; Expo Go and
older native binaries cannot start live voice.

Calls are foreground-only. Leaving the chat, locking the phone, switching apps,
or losing audio focus ends the call and releases the microphone and playback,
and returning never opens the microphone by itself.

Check microphone permission before requesting it: Android can launch its
permission activity even when access is already granted, and that temporary
background transition must not cancel a pending request. Test denial followed
by grant, and later starts with permission already granted.

```sh
npm run test -w packages/voice-client
npm run typecheck -w packages/voice-client
npm run test -w apps/mobile
npm run typecheck -w apps/mobile
npm run test -w apps/web -- lib/voice components/chat/RealtimeVoiceSession.test.ts
```

On a physical device with configured voice, STT, TTS and a reachable chat
model, check a spoken turn and audible reply, barge-in, mute, typed
interruption, End followed by normal text, repeated start/end, permission
denial, network loss, navigation away, and background or lock followed by
return. Check the saved conversation for duplicate turns and the microphone
indicator for cleanup. Test speaker and headset routes on both iOS and
Android, and first-reply echo on any new device or audio route; JavaScript
fixtures and bundle exports do not validate echo cancellation, Bluetooth
routing, or audio focus. Qualify latency on cellular and lossy networks, not
only local Wi-Fi: PCM16 over WebSocket uses far more bandwidth than a
compressed codec.

Metro selects the realtime SDK's browser exports, and startup installs missing
DOM events and text encoding streams from `event-target-shim`,
`@whatwg-node/events` and `@stardazed/streams-text-encoding`. After SDK or React
Native upgrades, recheck the polyfill tests, both native bundle exports, and
on-device text streaming and voice.

## Desktop validation

The desktop app needs a server at its API level, so run one from the same
worktree, e.g. `npm run dev:web`, and connect to it from `npm run dev:desktop`.
Development builds keep their server, sign-in, and window state in an
`overtchat-dev` profile, separate from installed builds.

```sh
npm run typecheck -w apps/desktop --
npm run test -w apps/desktop --
npm run build -w apps/desktop --
E2E_PORT=4791 npm run test:e2e -w apps/web -- connection-recovery.spec.ts sidebar.spec.ts desktop-updates.spec.ts
node --test .github/scripts/desktop-update-metadata.test.mjs .github/scripts/publish-desktop-updates.test.mjs
```

`npm run start -w apps/desktop --` runs the production build. Check connecting
(including an outdated server and a wrong address), signing in and out, chat
streaming, uploaded images, the menu commands, Change Server, zoom, fullscreen,
and the macOS titlebar with the sidebar open and collapsed.

Windows uses a frameless main window with its controls in the app header. After
building, validate them with an isolated source profile (no installed app or
saved sign-in is touched):

```sh
node --import tsx .github/scripts/smoke-desktop-windows-chrome.mjs
```

The smoke checks Windows `WM_NCHITTEST` at each button, because
Chromium-injected clicks bypass native drag regions and can pass even when
physical clicks fail. On a Windows desktop, also check dragging, edge resizing,
and header actions with the sidebar collapsed, the workspace files pane open,
light/dark themes, and zoom.

The connect screen discovers local servers at ports 4718 and 4717, plus the app
port in the manager's public installation state (following
`OVERTCHAT_CONFIG_DIR` and `OVERTCHAT_HOME`; never `stack.env`). Custom
source-development ports still require manual entry. After packaging for Linux
(below), a regression exercises discovery, selection, saved-server restoration,
compatibility failures and retry through real preload IPC:

```sh
xvfb-run -a dbus-run-session -- node .github/scripts/smoke-desktop-local-discovery.mjs apps/desktop/release/linux-unpacked/overtchat-desktop
```

Set `DESKTOP_SMOKE_ARTIFACT_DIR` to save a screenshot, and
`DESKTOP_DISCOVERY_LIVE_ORIGIN=http://localhost:4717` to also select a running
source server (it does not sign in). On macOS and Windows, run the same
regression against the compiled source app, alongside an installed app without
touching its profile:

```sh
npm run build -w apps/desktop --
node .github/scripts/smoke-desktop-local-discovery.mjs apps/desktop --source
```

Development builds never download or install an update. Force an update state
in the UI with a preset (`available`, `ready`, `downloading`, `error`,
`blocked`, `idle`); installed apps ignore it:

```sh
OVERTCHAT_DESKTOP_UPDATE_PREVIEW=available npm run dev:desktop
```

To also show a server update, start the web server with
`OVERTCHAT_SERVER_UPDATE_PREVIEW=1 npm run dev:web` and sign in as an
administrator; production servers ignore the flag. Qualify real signed and
Linux native updates using the release runbook.

On a Mac, package a local application with:

```sh
npm run package:mac -w apps/desktop --
```

Open `apps/desktop/release/mac-arm64/overtchat.app` on Apple Silicon, or
`apps/desktop/release/mac/overtchat.app` on Intel; append `--arm64` or `--x64`
to choose. The build is ad-hoc signed, not notarized or published, and uses the
`overtchat` profile, separate from `overtchat-dev`. Launch the `.app` normally
and approve its Keychain prompt to test saved sign-in; ad-hoc rebuilds can ask
again. Repeat the checks above in the `.app`, including sign-in across a full
quit and relaunch, microphone access, and loading images from the selected
server. See [Desktop macOS release](release.md#desktop-macos-release) for
Developer ID signing and notarization.

On Linux x64, build all downloadable formats without publishing:

```sh
npm run package:linux -w apps/desktop --
```

Install `binutils`, `rpm`, `cpio`, and `desktop-file-utils` to also run
`bash .github/scripts/package-desktop-linux.sh`, which verifies the unpacked
app and the app extracted from each download and writes SHA-256 checksums.
Output is under `apps/desktop/release/` with the prefix
`overtchat-X.Y.Z-linux-x64`, except the AppImage's stable filename
`overtchat-linux-x64.AppImage`. See [Desktop Linux release](release.md#desktop-linux-release)
for installation, sandbox requirements, credential storage, and native validation.

The packaged Linux smoke test requires a regular user, Xvfb, a session D-Bus,
and the Electron runtime libraries. It uses isolated XDG settings and a local
API fixture, never a production account. For the session-only storage case:

```sh
xvfb-run -a dbus-run-session -- node .github/scripts/smoke-desktop-linux.mjs /usr/bin/overtchat-desktop session
```

The `persistent` case additionally needs an unlocked GNOME Secret Service in
the same D-Bus session; pass `kwallet5` or `kwallet6` as a third argument to
test an unlocked KDE Wallet instead. CI shows the complete GNOME setup. Set
`DESKTOP_SMOKE_UPGRADE_DEB` to a higher-version candidate to install it between
the first two launches and verify encrypted sign-in survives; this needs
noninteractive `sudo apt-get` in an isolated test system.

### Windows packaging and qualification

On Windows x64, use Node 22 and npm 10.9.8 from the repository root:

```powershell
npm ci
npm run typecheck -w apps/desktop --
npm run test -w apps/desktop --
npm run package:windows -w apps/desktop --
node --import tsx .github/scripts/package-desktop-windows.mjs
```

The EXE, checksums, and `stable.yml` are written to `apps/desktop/release/`.
No signing credentials are required. See [Windows release validation](release.md#desktop-windows-release)
for the disposable-account installer/update smoke and interactive Windows checks.

## Management CLI validation

```sh
npm run test -w apps/cli --
npm run typecheck -w apps/cli --
npm run lint -w apps/cli --
npm run build -w apps/cli --
```

Use a disposable installation when testing setup or update. Changing only
`OVERTCHAT_CONFIG_DIR` and `OVERTCHAT_STACK_DIR` does not isolate Docker
containers, data volumes, or the host connector. Update checks must not need
Docker, read credentials, self-update, or write installation files; setup dry
runs still write preview files and an installation log. Connector installation
failures finish setup/update with a pending warning and retry on the next run.

To test the sandbox tiers before a sandbox version is published, tag a locally
built image as `ghcr.io/yoloyash/overtchat-sandbox:<version>` (or
`overtchat-sandbox-full`) and run setup in development mode, which ignores pull
failures. In the generated stack, the app reaches `http://sandbox:8080` with the
shared token while the sandbox has no route to the internet.

For identity provider sign-in, run `setup --dry-run` against a provider that
answers (the Keycloak realm in
[Identity provider sign-in validation](#identity-provider-sign-in-validation)
needs an address other than `localhost`) and check that the preview's
environment file carries the six `OIDC_*` values. After a real setup,
`installation.json` must not hold the client secret. A secret containing `$`
must reach the app unchanged: the environment file doubles each `$`, which
`docker compose config` shows as a single one.

Installer binary and terminal checks are documented in [Release process](release.md).

## Windows backend development

Production Windows deployment is in [Deploy](deploy.md#windows). On Windows,
`overtchat setup --development` requires Docker Desktop/WSL 2. With Agent
Connections selected, it packages the worktree's connector with the pinned Node
runtime, as on Linux and macOS. Use dedicated config/stack directories and a
disposable Docker volume for deployment tests. Release-candidate checks are in
[Windows backend qualification](release.md#windows-backend-qualification).
