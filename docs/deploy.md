# Deploy

Supports x86-64/arm64 Linux, Intel/Apple Silicon Macs, and x64 Windows 11 PCs.
The guided manager installs and updates OvertChat with Docker Compose.

## Install

For a guided overview, start with [Set up a server](https://overtchat.com/setup/).

```sh
curl -fsSL https://overtchat.com/install | sh
```

On Windows, use the PowerShell command in [Windows](#windows) instead.

Choose where to access OvertChat, local search, speech, voice and
[code execution](#code-execution), and whether to check for updates. The wizard
generates the configuration and secrets; no `.env` file editing is needed. On
Linux, it installs Docker if needed.
Open the printed private setup link, create the administrator account,
and add your model endpoint in the web app. The link prefills a one-time setup
code that proves you operate this server. If you open the regular server address,
enter the code manually. Run `overtchat status` on the server to show the link
again; the code is also available in `overtchat logs` before setup completes.

The code survives restarts and stops working after the administrator account is
created. Treat the link and code as private until then. Existing installations
with accounts do not require a code. This is only for initial setup; use
[password recovery](#password-recovery) if you cannot sign in afterward.

```sh
overtchat setup     # change access, services, sign-in, or update notifications
overtchat status    # check versions and service status
overtchat update    # update the managed stack
overtchat restart   # stop and start the managed stack
overtchat logs -f   # follow container logs
overtchat reset-password # recover an account password
```

Only one setup or update runs at a time; if another is running, wait and retry.
If replacing the CLI or connector is interrupted, rerun the same command as the
same user with the same directory overrides; it restores or finishes the
replacement before continuing. Keep the `.previous` and `.update.json` files
beside the executables until then. On Windows, if `overtchat` is missing after
an interrupted update, rerun the PowerShell installer. This recovery covers
executables only: database migrations are forward-only and no update rolls them
back, so [back up](#logs-and-backup) before updating.

Voice requires both STT and TTS. Bundled Parakeet and Kokoro support native
Apple acceleration on Apple Silicon with macOS 14 or later, and CPU or NVIDIA
GPU containers on Linux and on Windows with Docker Desktop/WSL 2. CPU containers
remain available on Macs, including Intel Macs. Setup can install NVIDIA Container
Toolkit on supported Linux systems. Kokoro needs roughly 3–4 GB VRAM, so choose CPU
if GPU memory is limited.

### Verify the download

The installers are short scripts. To read one before it runs, download it first:

```sh
curl -fsSLo overtchat-install.sh https://overtchat.com/install
less overtchat-install.sh
sh overtchat-install.sh
```

The script downloads the CLI from the GitHub release it names and checks the
release's SHA-256 checksum. Releases cannot be changed once published, and the
release workflows sign build provenance for every CLI binary, connector package
and server image. To check that a file was built by OvertChat's release workflow
from this repository, use the [GitHub CLI](https://cli.github.com/), with
`X.Y.Z` from `cliVersion` or `appVersion` in the
[release manifest](https://overtchat.com/install-manifest.json):

```sh
gh release download cli-vX.Y.Z --repo yoloyash/overtchat --pattern overtchat-linux-amd64
gh attestation verify overtchat-linux-amd64 --repo yoloyash/overtchat
gh attestation verify oci://ghcr.io/yoloyash/overtchat-app:X.Y.Z --repo yoloyash/overtchat
```

To install that binary without the script, run
`install -m 0755 overtchat-linux-amd64 ~/.local/bin/overtchat`, then
`~/.local/bin/overtchat setup`. Older releases are neither locked nor signed;
they have checksums only.

### macOS

Install and start [Docker Desktop for Mac](https://docs.docker.com/desktop/setup/install/mac-install/),
then run the installer as your normal user while logged in to the Mac desktop.
Agent Connections run as a LaunchAgent and start at login. Enable Docker
Desktop's start-at-login setting to start the stack automatically.

Connector logs are in `~/Library/Logs/OvertChat/connector.log` and
`connector.error.log`, each limited to 10 MiB with three rotated backups.

On Apple Silicon with macOS 14+, setup recommends native Apple acceleration for
speech; run `overtchat setup` to switch between it and CPU containers. It
installs private Python, FFmpeg and model files (several GB) in the managed
stack's `apple-speech/` directory, which is not pruned automatically, and runs
as a LaunchAgent on loopback port 5093. Speech needs a logged-in desktop user
and an awake Mac; models share system memory and requests queue on one worker.

### Windows

Windows needs an x64 PC with Windows 11 and
[Docker Desktop](https://docs.docker.com/desktop/setup/install/windows-install/)
using the WSL 2 backend and Linux containers. Start Docker Desktop once to finish
its first-run setup, and enable **Start Docker Desktop when you sign in**. For
Agent Connections, also install your provider CLIs and sign in to them as your
desktop user. The connector bundles its own Node.js runtime.

In 64-bit PowerShell, as your normal desktop user (not administrator), run:

```powershell
irm https://overtchat.com/install.ps1 | iex
```

The installer verifies the release checksum, installs `overtchat.exe` in
`%LOCALAPPDATA%\Programs\OvertChat\bin`, adds it to your user PATH (reopen other
terminals to use it), then starts setup. Run setup and updates from the desktop
session rather than over SSH: Docker Desktop's credential helper can fail image
pulls from an SSH logon with "A specified logon session does not exist".

The Windows binaries are not code-signed yet. Smart App Control or organization
policies may block them; do not disable those protections to install OvertChat.

| Data | Location |
| --- | --- |
| Configuration, secrets, install log | `%LOCALAPPDATA%\OvertChat\config`, accessible only to your user and SYSTEM |
| Compose files | `%LOCALAPPDATA%\OvertChat\stack` |
| Connector runtimes | `%LOCALAPPDATA%\Programs\OvertChat\connector`, launched by `bin\overtchat-connector.cmd` |
| Database | The managed Docker volume |

Resetting or uninstalling Docker Desktop or WSL can delete the volume; back up the
volume and the configuration directory first. Custom `OVERTCHAT_CONFIG_DIR` and
`OVERTCHAT_STACK_DIR` values must be dedicated directories, because the manager
replaces the configuration directory's permissions.

The Host Connector runs as a Task Scheduler task for your signed-in user, without
administrator rights or a stored password, and restarts if it exits with an
error. It uses your Windows provider credentials and `%USERPROFILE%\.ssh\config`,
so native and SSH agents both work. OvertChat is only available while the PC is
awake and you are signed in; it is not a Windows system service.

```powershell
overtchat status
overtchat update
overtchat logs connector --tail 100
overtchat logs install --tail 100
```

Connector logs rotate in the configuration directory's `windows-service` folder.
`overtchat-connector service-stop` stops and disables the task, `service-install`
enables and starts it again, and `service-uninstall` removes only the task,
keeping credentials and session history. Custom installations must set the same
`OVERTCHAT_CONNECTOR_CONFIG` for these commands.

NVIDIA speech acceleration uses Docker Desktop's WSL GPU support. Install a
current NVIDIA Windows driver, not Linux drivers or the NVIDIA Container Toolkit.
Setup checks GPU access inside a container before selecting CUDA; CPU speech
works without a GPU.

LAN access is subject to Windows Firewall; allow the app port only on private
networks you intend to serve. Windows ARM64, Windows Server, and service-account
deployments are not supported.

## Minimal Compose

Use [`compose.minimal.yml`](../compose.minimal.yml) to run only the app and
Redis without installing anything on the host. It works with Docker Compose,
`podman-compose`, and Docker Compose against a rootless Podman socket. It uses
only named volumes, so no SELinux relabeling or host path ownership is needed.

1. Download it into an empty directory and rename it `compose.yml`.
2. Set `BETTER_AUTH_URL` and `HOST_CONNECTOR_URL` to the address you open in
   your browser. Keep the published port on `127.0.0.1` behind a reverse proxy
   (to add one for a certificate you already have, see
   [Use your own certificate](#use-your-own-certificate)), or change it to
   `"4718:4717"` to listen on every interface.
3. Create the session secret beside the file. Compose refuses to start without it:

   ```sh
   echo "BETTER_AUTH_SECRET=$(openssl rand -hex 32)" > .env
   ```

4. Start the stack and read the setup code from the app's logs:

   ```sh
   docker compose up -d        # or: podman compose up -d
   docker compose logs app     # [setup] Create your administrator account with setup code …
   ```

Keep `.env` and the `overtchat-data` volume. Changing `BETTER_AUTH_SECRET`
signs everyone out and invalidates stored two-factor secrets.

This stack has no bundled search, speech, or voice containers. Configure Brave
or an existing SearXNG instance, and OpenAI-compatible TTS or STT, under
**Settings → Services**. The app no longer uses Redis; you can remove the
`redis` service and `REDIS_URL`. Reverse
proxies must forward WebSocket upgrades (see
[Cloudflare Tunnel or another reverse proxy](#cloudflare-tunnel-or-another-reverse-proxy)).
To reach a model server on the host, use `host.containers.internal` with Podman;
with Docker, add `extra_hosts: ["host.docker.internal:host-gateway"]` to `app`.

Coding agents do not need to run on this server. Install the Host Connector on
the computer with your agents and projects: open **Settings → Agents**,
choose **Pair a connector**, and run the displayed command there. The connector
only makes outbound HTTP(S) and WebSocket connections to `HOST_CONNECTOR_URL`.
The app container needs no access to SSH keys, the Docker or Podman socket, or
host directories. Standalone connectors support Linux and macOS.

#### Connector address and transport

The connector carries a token that lets this server run processes on the
connector's computer, so the pairing command refuses cleartext HTTP to any
address other than the server itself:

| `HOST_CONNECTOR_URL` | Result |
| --- | --- |
| `http://127.0.0.1:4718` or `http://localhost:4718` | Works. Only a connector on the server itself can use it. |
| `https://…` | Works. The connector host must trust the certificate. |
| `http://192.168.0.5:4718`, `http://nas.lan:4718`, any other `http://` | Refused with "uses plain HTTP to an address other than this machine" unless `HOST_CONNECTOR_ALLOW_INSECURE_HTTP=true` is set on the app. |

For a server you only open over plain HTTP on a trusted private network,
set `HOST_CONNECTOR_ALLOW_INSECURE_HTTP: "true"` in the app's environment.
The pairing command then includes `--allow-insecure-http`, the connector
records that choice, and both sides log a warning. Anyone who can read traffic
on that network path can read the connector token and act as the server, which
is the same exposure as the plain-HTTP browser session to the same address.

To keep HTTPS on a LAN instead:

- Tailscale Serve gives a trusted certificate with no configuration on the
  connector host; see [Tailscale](#tailscale).
- With your own CA (for example `mkcert`), the connector runs under Node,
  which does not read the operating system trust store. Add
  `Environment=NODE_EXTRA_CA_CERTS=/path/to/rootCA.pem` with
  `systemctl --user edit overtchat-connector.service` on Linux, or an
  `EnvironmentVariables` entry in
  `~/Library/LaunchAgents/com.overtchat.connector.plist` on macOS, then
  restart the service.

For a quick test from another computer without certificates, forward the
server's port over SSH and pair against loopback. This passes the HTTPS
check because the connector only ever talks to `127.0.0.1`:

```sh
ssh -N -L 14718:127.0.0.1:4718 user@server
# In another terminal, run the pairing command with
# --server http://127.0.0.1:14718
```

The tunnel must stay open for as long as the connector runs, so it suits a
test session rather than a permanent install.

For password recovery, see
[manual installations without the management CLI](#manual-installations-without-the-management-cli).

### Use your own certificate

To serve HTTPS with a certificate and key you already have for your domain, add
a [Caddy](https://caddyserver.com/) service to the Minimal Compose file. It
passes everything to the app, including WebSocket upgrades and streamed replies.

1. Create `Caddyfile` beside `compose.yml`, with your domain:

   ```
   chat.example.com {
   	tls /certs/fullchain.pem /certs/privkey.pem
   	reverse_proxy app:4717
   }
   ```

2. Add the service under `services:` in `compose.yml`, mounting the directory
   that holds the two files:

   ```yaml
     caddy:
       image: docker.io/library/caddy:2
       restart: always
       ports:
         - "443:443"
         # Optional: sends http:// visits to https://.
         - "80:80"
       volumes:
         - ./Caddyfile:/etc/caddy/Caddyfile:ro
         - /path/to/certificates:/certs:ro
       depends_on:
         - app
   ```

3. Set `BETTER_AUTH_URL` and `HOST_CONNECTOR_URL` to `https://chat.example.com`
   and run `docker compose up -d`.

Use the full-chain file as the certificate. The paths after `tls` are paths
inside the container. certbot's `live` directory holds links into `archive`, so
mount all of `/etc/letsencrypt` and use
`/certs/live/chat.example.com/fullchain.pem` and `privkey.pem`.

Caddy reads the files when it starts. After each renewal, load the new ones:

```sh
docker compose exec caddy caddy reload --config /etc/caddy/Caddyfile --force
```

To use another port, publish it instead, for example `"8443:443"`, and include
it in both addresses (`https://chat.example.com:8443`). Rootless Podman cannot
publish ports below 1024 by default, so it needs another port, and the key file
must be readable by your user. If the certificate comes from your own CA, see
[Connector address and transport](#connector-address-and-transport) for the
Host Connector.

### Minimal Compose updates

Administrators see **Server update available** in the account menu when a newer
stable release is published. Because the file sets
`OVERTCHAT_UPDATE_METHOD=compose`, the notice shows the Compose steps rather
than the management CLI. `DISABLE_UPDATE_CHECK=true` turns the check off.

To update manually, change the image tag (or set `APP_VERSION` in `.env`), then
run `docker compose pull && docker compose up -d`. Database migrations run at
startup and are forward-only; never move to an older tag. Back up first:

```sh
docker compose exec app node -e '
const db = new (require("better-sqlite3"))("/app/data/chat.db");
db.backup("/app/data/backup.db").then(() => db.close()).catch(error => {
  console.error(error); process.exitCode = 1; db.close();
});
'
docker compose cp app:/app/data/backup.db ./backup.db
docker compose cp app:/app/data/uploads ./uploads   # attachments and generated images
```

For automatic updates, use `ghcr.io/yoloyash/overtchat-app:latest`, which moves
only after a release is promoted to stable. With Podman, also uncomment the
`io.containers.autoupdate` label in the file and run the stack as
[systemd units](#start-on-boot-with-rootless-podman). Then enable the daily check:

```sh
podman auto-update --dry-run    # shows whether a newer image is available
systemctl --user enable --now podman-auto-update.timer
```

If the updated container fails to start, Podman restores the previous image but
not the database, so keep backups. With Docker, a tool that watches image tags
can update or notify for `:latest` in the same way.

### Start on boot with rootless Podman

The stack uses `restart: always`, which is the policy Podman's
`podman-restart.service` starts at boot. Enable it and allow your user's
services to run without a login session:

```sh
systemctl --user enable podman-restart.service
loginctl enable-linger "$USER"
```

Alternatively, run the containers as systemd units, which automatic updates
require. Start the stack once with `podman compose up -d` to create its
network, volume, and containers, then replace the containers with units. These
commands use the default `podman-compose` names for a directory called
`overtchat`:

```sh
mkdir -p ~/.config/systemd/user && cd ~/.config/systemd/user
podman generate systemd --new --files --name overtchat_redis_1
podman generate systemd --new --files --name \
  --after container-overtchat_redis_1.service \
  --requires container-overtchat_redis_1.service overtchat_app_1
# Let each unit, not podman-compose, own its container.
sed -i '/PODMAN_SYSTEMD_UNIT=podman-compose/d' container-overtchat_*.service
chmod 600 container-overtchat_*.service
podman rm -f --depend overtchat_redis_1
systemctl --user daemon-reload
systemctl --user enable --now container-overtchat_redis_1.service container-overtchat_app_1.service
loginctl enable-linger "$USER"
```

The units contain the app environment, including `BETTER_AUTH_SECRET`; keep
them private like `.env`. From then on, manage the stack with `systemctl --user`
rather than `podman compose`. To apply Compose file changes, run
`systemctl --user disable --now container-overtchat_app_1.service container-overtchat_redis_1.service`,
then `podman compose up -d`, and repeat these steps.

## Password recovery

On web, desktop, and mobile, **Forgot password?** explains how to get help.
Ask an administrator to open **Settings → Users → Reset password** for your
account. Another administrator can also reset an admin account. The acting
administrator must enter their own current password, then enter and confirm
the replacement. Share the replacement privately. Users can change it afterward
in **Settings → Security**; there is no forced change at the next login.

If the only administrator, or all administrators, are locked out, run this on
the server as the operating-system user who manages the installation:

```sh
overtchat reset-password
```

The command requires an interactive terminal and a running app. It reads the
saved installation and its management secret, verifies the installation at its
local port, and prompts for the account email and the replacement password twice.
Passwords are masked and never passed as command-line arguments. It does not
require an OvertChat login, follow redirects, or use the public access URL. Use
the same `OVERTCHAT_CONFIG_DIR` override as setup if the installation uses a
custom location.

An account that only signed in through an
[identity provider](#sign-in-with-an-identity-provider) has no password;
both the administrator's reset and `overtchat reset-password` give it one.

Every successful recovery signs out all of that account's web, desktop, and
mobile sessions. Sign in again with the replacement password. Chats, settings,
and administrator/user roles are preserved. Other accounts remain signed in.
Recovery does not enable email delivery or provide public self-service reset links.

### Manual installations without the management CLI

The running app also accepts recovery at
`POST /api/internal/management/password-reset`, authenticated with the app's
`OVERTCHAT_MANAGEMENT_SECRET`, not a user or Host Connector token. If this secret
is unset, generate a random value of at least 32 characters, configure it in the
app's environment, and recreate/restart the app using your existing deployment
procedure. Keep `BETTER_AUTH_SECRET` and the data mount unchanged.

With Python 3 available on the server host, run the following interactive command.
Enter the app's published local port (normally 4718 for Compose, or 4717 for a
source server) and the matching management secret. Both the secret and passwords
are hidden; the request goes only to loopback and refuses redirects:

```sh
python3 -c '
import getpass, json, urllib.request, urllib.error
port = int(input("Local app port: "))
if not 1 <= port <= 65535:
    raise SystemExit("Invalid port.")
secret = getpass.getpass("Management secret: ")
email = input("Account email: ").strip().lower()
password = getpass.getpass("New password: ")
if not 8 <= len(password) <= 128:
    raise SystemExit("Use between 8 and 128 characters.")
if password != getpass.getpass("Confirm new password: "):
    raise SystemExit("Passwords do not match.")
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None
opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
request = urllib.request.Request(
    f"http://127.0.0.1:{port}/api/internal/management/password-reset",
    data=json.dumps({"email": email, "newPassword": password}).encode(),
    headers={"Content-Type": "application/json", "Authorization": f"Bearer {secret}"},
    method="POST",
)
try:
    with opener.open(request, timeout=15) as response:
        result = json.load(response)
except urllib.error.HTTPError as error:
    raise SystemExit(f"Recovery failed (HTTP {error.code}). Check the email, secret, and app version.")
except urllib.error.URLError:
    raise SystemExit("Could not reach the local app.")
if result.get("status") is not True:
    raise SystemExit("The server did not confirm recovery.")
print("Password reset. All sessions for this account have been signed out.")
'
```

## Two-factor authentication

Anyone can turn on two-factor in **Settings → Security**: confirm the password,
scan the QR code with an authenticator app such as 1Password, Google
Authenticator, or Authy (or type the key), enter a code, and save the ten
backup codes. Sign-in then asks for a code from the app after the password.
Each backup code works once; **New backup codes** replaces them.

### Approve sign-ins from a signed-in device

Instead of typing a code, a sign-in can be approved from a browser, desktop app,
or phone where the account is already signed in, by picking the two-digit
number the new sign-in shows. Web and desktop windows ask while visible; the
mobile app asks while open and, with **Settings → Notifications → Sign-in
requests** on, by push notification. An authenticator app is still required to
turn two-factor on and remains the fallback. The request shows the sign-in's
address only when a proxy sets the forwarded-address header.

An administrator can remove another user's authenticator, for example after a
lost phone, in **Settings → Users → Reset two-factor**. The acting administrator
enters their own current password. If every administrator is locked out, run
this on the server the same way as [password recovery](#password-recovery):

```sh
overtchat reset-two-factor
```

Both remove the authenticator and backup codes and sign out all of that account's
sessions; the user signs in with their password and can set two-factor up again.
Manual installations can send `{"email": "..."}` to
`POST /api/internal/management/two-factor-reset` with the management secret,
like the password-recovery request above.

Setting `OVERTCHAT_REQUIRE_ADMIN_TWO_FACTOR=true` in the app's environment makes
administrators set up two-factor before they can use the app, and keeps them
from turning it off. Other users can still choose.

## Sign in with an identity provider

OvertChat can sign people in through one OpenID Connect provider that you
run or trust, such as Authentik, Authelia, Keycloak, Pocket ID, or Microsoft
Entra ID.

On a managed installation, run `overtchat setup` and choose **Set up now** at
"Sign in with an identity provider?". Setup shows the redirect address to
register with the provider, then asks for the issuer URL, the client ID and
secret, the name on the sign-in button, whether a first sign-in creates an
account, and whether to turn password sign-in off. It warns when it cannot
read the provider's configuration from the server, and does not accept a
`localhost` issuer, which the app's container could not reach. Rerun setup to
change the settings, to turn the provider off, or to turn passwords back on;
the saved client secret is kept unless you type a new one. Updates and
unattended runs keep the choice. The settings below describe what each answer
does.

With Compose, it is configured from the app's environment and stays off until
the issuer, client ID, and client secret are all set. A partial or unusable
configuration leaves it off and says why in the app's logs.

1. In the provider, create a confidential (web) client with the redirect
   address `<BETTER_AUTH_URL>/api/auth/callback/oidc`, for example
   `https://chat.example.com/api/auth/callback/oidc`, and the `openid`,
   `profile`, and `email` scopes. `BETTER_AUTH_URL` must be the address people
   open; the app derives the redirect address from it.
2. Set the variables below and recreate the app container. The login screen
   then shows **Continue with** and the provider's name.

| Variable | Meaning |
| --- | --- |
| `OIDC_ISSUER_URL` | The provider's issuer, for example `https://id.example.com` or `https://id.example.com/realms/home`. The app reads `/.well-known/openid-configuration` below it, so the address must be reachable from the app container as well as from browsers. |
| `OIDC_CLIENT_ID`, `OIDC_CLIENT_SECRET` | The client you created. Keep the secret in `.env`; quote it with single quotes if it contains `$`. |
| `OIDC_PROVIDER_NAME` | What the button calls the provider. Defaults to `SSO`. |
| `OIDC_AUTO_CREATE_USERS` | `true` creates an account, with the user role, the first time someone signs in. Off by default: only people who already have an account can sign in. |
| `OIDC_DISABLE_PASSWORD_LOGIN` | `true` turns password sign-in off for everyone. Ignored unless the provider is configured. |

**Who can sign in.** A first sign-in is matched to the OvertChat account with
the same email address; afterwards the account is recognized by the provider's
own ID for that person, so a later email change at the provider does not move
them to another account. Without `OIDC_AUTO_CREATE_USERS`, add people in
**Settings → Users** first, using the email address the provider reports. With
it, anyone the provider lets through gets an account, so restrict who may use
the client in the provider. Disabled accounts stay refused either way.

Matching by email means OvertChat trusts the provider's email addresses,
verified or not. Anyone who can sign in to the provider with an administrator's
email address becomes that administrator. Only connect a provider where people
cannot choose their own email address, or where you control who has an account.

**Two-factor.** A sign-in through the provider does not ask for OvertChat's
two-factor code or sign-in approval; require a second factor at the provider
instead. `OVERTCHAT_REQUIRE_ADMIN_TWO_FACTOR` applies to administrators who
have a password, and to nobody once passwords are off.

**Turning passwords off.** With `OIDC_DISABLE_PASSWORD_LOGIN=true` the server
refuses password sign-ins and the apps show only the provider button. In a
browser the login page goes straight to the provider, so someone already
signed in there is let in without a click. It stays on the button after
signing out and when a sign-in fails. Password
and two-factor settings, and the administrator's password resets, are hidden.
New users are added by email address only. If the provider is unreachable, set
the variable back to `false`, recreate the app container, and sign in with a
password; on a managed installation, rerun `overtchat setup` and keep
passwords. That needs an administrator who has one: the account created during
setup does, and accounts that only ever signed in through the provider do not.
[Password recovery](#password-recovery) gives any account a password,
including one that never had one, so `overtchat reset-password` gets an
administrator back in either way.

**Apps.** The desktop and mobile apps open the provider in the system browser,
so saved passwords and passkeys work, and return to the app when it is done.
The desktop app listens on a port of its own computer for that return, only
while a sign-in is in progress. Older app versions show only the password form,
so update them before turning passwords off. Signing out of OvertChat does not
sign out of the provider.

Refusals are shown on the login screen. "Doesn't have an OvertChat account on
this server" means no account has that email address and
`OIDC_AUTO_CREATE_USERS` is off. "Didn't share your email address" means the
provider's client is missing the `email` scope or claim.

## Choose how to access OvertChat

First-time installation and `overtchat setup` use the same access question.
Rerunning setup lets you change it without reinstalling or losing data, and
restores the previous network settings if the new ones fail to start. Updates
preserve the choice. `overtchat setup --dry-run` writes a preview without saving
settings or changing Tailscale routes.

| Choice | Behavior |
| --- | --- |
| Only on this computer | Opens at `http://localhost:4718`; the published port listens only on loopback. |
| On my home network | Detects a LAN address and configures login for that address and localhost. The published port listens on all interfaces, subject to the host firewall. |
| From anywhere with Tailscale | Uses Tailscale Serve to provide private HTTPS access to an app listening on loopback. |
| From anywhere with OvertChat Cloud (beta) | Links this server to an OvertChat Cloud account and publishes it at `https://<name>.overtchat.app` through the OvertChat relay. |
| Advanced setup | Uses your HTTPS address through an existing Cloudflare Tunnel or another reverse proxy. |

Fresh installations suggest the home network option when a LAN address is
detected, otherwise local access. The final output labels the address to use
on this computer or other devices. `localhost` always means the device opening
the address; it does not refer to your server from your phone.

Use **Customize the port or additional addresses?** to change the app port or
add browser addresses. When the main address uses HTTPS, additional addresses
must also use HTTPS because authentication uses secure cookies. These are
accepted login addresses; DNS, proxies, and network reachability must also be
configured. Setup handles the authentication environment automatically.

### Tailscale

Install and connect Tailscale on the OvertChat host first. Setup checks that
Tailscale is available, signed in, connected, and has a device DNS name. If it
is missing, it shows **Tailscale not found** and lets you retry or select another
access option. For sign-in, a stopped connection, or pending device approval,
setup explains the next step. It does not install Tailscale or sign in for you.

Setup adds a persistent Serve route to the app's loopback port, on HTTPS port
443; if another app uses that port, you can choose another HTTPS port. It only
manages its own route and never resets
the device's other Serve or Funnel configuration.

On Linux, the current user needs permission to manage Tailscale Serve. If needed,
run `sudo tailscale set --operator=<your-linux-username>`. If HTTPS needs enabling,
complete the link printed by Tailscale and retry. See
[Tailscale Serve](https://tailscale.com/docs/features/tailscale-serve).
The first HTTPS request may wait while Tailscale issues a certificate. If the
initial check times out, wait briefly and retry.

Open the printed `https://<device>.<tailnet>.ts.net` address on a device connected
to Tailscale and sign in to OvertChat normally. Access follows your Tailscale
network permissions. Serve resumes after a host restart. Changing access mode
or ports removes the previous OvertChat Serve route; externally changed routes
must be resolved before setup can remove them.

### OvertChat Cloud

OvertChat Cloud gives this server an address such as
`https://smiths.overtchat.app` that works on any device, including for people
who don't use Tailscale. Nothing is installed on the devices that open it, and
no ports are opened on your network. It is in beta, with a limited number of
spots.

Choose **From anywhere with OvertChat Cloud (beta)**. Setup shows a code and a
link to `account.overtchat.com/device`; open the link on any device, sign in with Google,
and confirm that the code matches. If the account has no address yet, setup
asks for a name. Names use 3–30 lowercase letters, numbers, and hyphens, and
cannot be changed later. Setup then links the server, starts the tunnel, and
waits for the first HTTPS certificate, which can take a minute or two.

How it works:

- The `cloud-tunnel` container holds an outbound connection to the relay. The
  `cloud-proxy` container (Caddy) holds this server's HTTPS certificate from
  Let's Encrypt and forwards to the app. The app's port stays on loopback.
- Visitor connections are encrypted all the way to this server. The relay routes
  them by name without decrypting them, so it cannot read chats or passwords.
  The relay is open source at
  [yoloyash/overtchat-relay](https://github.com/yoloyash/overtchat-relay),
  whose README lists what it can see and how to check that visitors get this
  server's own certificate.
- The relay passes on each visitor's address, so sign-in rate limits apply per
  visitor rather than to the tunnel.
- The server's credential is stored with the other installation secrets. Linking
  another server to the same account replaces it, and the previous server's
  address stops working.

The address is public: anyone can reach the sign-in page, and every account on
the server can sign in from anywhere. Use strong passwords. Administrators must
set up [two-factor authentication](#two-factor-authentication) before they can
use the app, and other users are encouraged to. Choosing another
access option removes the tunnel and proxy containers, which takes the address
offline; the name stays reserved for your account.

Use `overtchat logs cloud` for the tunnel and `overtchat logs cloud-proxy` for
certificate status. Manage or delete the account at `account.overtchat.com`.

### Cloudflare Tunnel or another reverse proxy

Select **Advanced setup**, enter the HTTPS address you will open (for example,
`https://chat.example.com`), choose Cloudflare Tunnel or another reverse proxy,
then select where it runs:

| Tunnel/proxy placement | Service destination |
| --- | --- |
| Directly on the OvertChat host | `http://127.0.0.1:4718` (or the selected app port) |
| Docker on the same host | `http://app:4717`, with the proxy connected to OvertChat's Docker network |
| Another computer | `http://<OvertChat host LAN IP>:4718` (or the selected app port); allow the proxy through the host firewall |

For Docker, setup prints the external network name, normally
`overtchat_default`. Attach the proxy container to that network and declare it
as an external network in the proxy's Compose configuration so the connection
survives recreation. `localhost` inside a proxy container refers to that
container. Same-host proxy modes keep the app's published port on loopback;
the remote proxy option publishes it on all interfaces.

For Cloudflare, create a published application route with your hostname and
the service destination above. Manage your tunnel, domain, and credentials in
Cloudflare; OvertChat does not install `cloudflared` or collect tunnel tokens.
See [Cloudflare Tunnel setup](https://developers.cloudflare.com/tunnel/setup/).
Other reverse proxies must terminate HTTPS and support WebSocket upgrades.
Pass request headers through unchanged, and do not require an `Origin` header
on writes: the mobile apps and the CLI are not browsers and send none, and the
desktop app sends `Origin: overtchat://app`. OvertChat refuses cross-site
browser writes itself. A proxy that refuses a request answers with its own
error page, which the apps can only show as a status, such as
"Login failed (403)".

Choose **Check connection** after configuring the route. Setup verifies that
the address reaches this particular installation without sending management
credentials to the public address. It checks HTTPS using normal certificate
validation and does not follow redirects to an access gateway. This confirms
the app route, not every client device's permissions or WebSocket support.

You can retry or finish with **Connection pending**, then rerun `overtchat setup`
after configuring the tunnel. `overtchat status` reports the last check result.
When switching away from an externally managed tunnel or proxy, remove its
route in that service as well; setup only removes routes it manages in Tailscale.

## Connect models and services

Service URLs must be reachable **from the app container**:

- On the same host: `http://host.docker.internal:<port>`.
- On another machine: its LAN URL. Use an IP address or a name your DNS server
  resolves. `.local` (mDNS) names are resolved by the host, not by the
  container's DNS, so they usually fail there.
- Existing search or speech: select it in `overtchat setup`.
- Search uses bundled SearXNG by default; choose another provider under
  **Settings → Services → Search**. Keenable logs requests under its default
  policy, with or without an API key.
- MCP: configure under **Settings → Tools**. STDIO commands run in the container.
- Coding-agent executables and credentials belong on the Host Connector machine
  or selected SSH host. Configure connections on the web before using them on
  Android or iOS.

Browsers allow the microphone only over HTTPS outside localhost. Reverse proxies
must support WebSocket upgrades; realtime voice uses the app's existing origin.

### Custom image backends

An image model with **Custom (OpenAI-compatible)** takes an optional API key
and a base URL ending at the API root, such as `http://host:8731/v1`; OvertChat
appends `/images/generations`. Turn on **Supports image editing** only for a
backend and model that accept multipart `/images/edits` requests. A configured
size such as `512x512` overrides the sizes chats suggest, and blank uses the
backend's default. **Editing size** overrides it for edits: blank inherits it,
and `auto` uses the backend's default. **Extra request parameters** is a JSON
object for settings such as `seed`; it cannot replace the model, prompt, size,
response format, image count, streaming mode or reference images.

The backend must answer synchronously with one PNG, JPEG, WebP or GIF image in
`data`, as `b64_json` or an inline base64 `url`; remote image URLs are not
fetched. **Usage cost** rates apply to the token usage the backend reports with
each image (`input_tokens` or `prompt_tokens`, and `output_tokens` or
`completion_tokens`); a backend that reports none leaves images unpriced.

### Agents on several machines

Each computer runs its own Host Connector, and an administrator can have as
many as they need under **Settings → Agents**. Agents on a machine with a
connector start in your own session there, so they use the sign-ins, credential
store, and tools you use in a terminal on that machine. A machine that is only
reached over SSH runs its agents in an SSH session instead; on macOS and Windows
that session cannot read the operating system's credential store, so a tool
signed in from the desktop can report that it is signed out.

There are two ways to give a machine a connector:

- **Run the command on it**: choose **Add a machine** and run the displayed
  command on that computer. Standalone connectors support Linux and macOS. This
  connector dials the server itself, so the server needs an address that
  computer can open (see below).
- **Let a connector set it up over SSH**: in **Add workspace**, choose
  **SSH host** and pick the machine. The connector whose SSH configuration
  lists it installs a connector there and from then on keeps one SSH connection
  open to it. The machine's connector reaches the server through that
  connection: a loopback port on the machine is forwarded to the server, so the
  server needs no address the machine can open and nothing new listens on a
  network. The first setup can take a few minutes. The machine must be Linux or
  macOS with `curl`; on macOS you must be logged in at its desktop (a locked
  screen is fine). When the install cannot be done, the dialog says why and
  offers **Continue over SSH**. Windows machines always stay on SSH.

A machine you already use over SSH keeps working that way until you choose
**Install connector** beside it. Its workspaces and chats then move to its own
connector, and anything still running there over SSH is stopped. Agent session
files stay on the machine.

One machine has one entry. If the machine already has a connector paired with
this server under your account, nothing is installed and its SSH workspaces join
that connector. A connector paired with another server or account is left
alone, and the machine stays on SSH.

The machine list shows **Through _name_ over SSH** for a machine set up this
way. When its SSH connection drops, the linking connector reconnects on its
own, waiting at most 30 seconds between attempts, and the list shows the reason
while it cannot. Such a machine is offline whenever the connector that links it
is offline.

A connector that dials the server itself needs an address its computer can
open. The pairing command uses `HOST_CONNECTOR_URL`. When that is a loopback
address, as it is on managed installations, the command for another computer
uses the first of `BETTER_AUTH_URL` and `EXTRA_TRUSTED_ORIGINS` that it can use
under the rules in
[Connector address and transport](#connector-address-and-transport). A server
that is only opened on its own computer cannot pair a connector elsewhere by
command: set machines up over SSH instead, or
[choose another way to access OvertChat](#choose-how-to-access-overtchat).

#### Connector updates

| Connector | How it is updated |
| --- | --- |
| Installed by `overtchat setup` on the server | With the server, by `overtchat update`. |
| Set up over SSH | Automatically, by the connector that links it, each time the SSH connection comes up. It is brought to that connector's version and never moved to an older one. |
| Installed with the command | **Update** beside it in the machine list, shown when it is older than the server expects. The upgrade command stays available if the update fails, and is the only way for a connector that was not installed by the installer. |

An update restarts the connector, which interrupts agents running on that
machine; their sessions can be continued afterwards. A failed update leaves
the previous version running and shows what the installer reported.

#### Removing a machine

Removing a connector removes its workspaces and chats from OvertChat; the files
and native agent sessions stay on the machine.

- A machine set up over SSH also has its connector uninstalled: the service,
  the program files, and the pairing. If the connector that links it is offline
  at that moment, only the entry is removed; run
  `~/.local/bin/overtchat-connector uninstall` on the machine to finish.
- A connector installed with the command keeps running on its machine but is
  refused by the server. Run `~/.local/bin/overtchat-connector uninstall` there
  to remove it.
- A connector cannot be removed while machines reach the server through it.
  Remove those machines first.

### Windows SSH workspaces

Native Windows OpenSSH targets can use either the default Command Prompt shell
or PowerShell. Keep the existing SSH alias and key configuration. The connector
detects the host before executing commands; selecting a Windows host does not
require changing its default SSH shell or installing a remote OvertChat service.

Install Node.js 22 and the desired Windows-compatible coding-agent CLI on the
target. Git for Windows is needed for repository features. These executables
must be available to the SSH user, which can have a different environment from
an interactive desktop terminal. The Windows bootstrap uses Windows PowerShell
5.1, including `Add-Type`, and Windows Job Objects to own the launched process
tree; restricted PowerShell environments that disallow `Add-Type` are unsupported.

If Node is installed outside the SSH PATH, set `OVERTCHAT_SSH_NODE_PATHS` in the
**connector's** environment to a JSON map of aliases to absolute executable paths:

```sh
OVERTCHAT_SSH_NODE_PATHS='{"gaming-pc":"C:\\Program Files\\nodejs\\node.exe"}'
```

Restart the connector after changing its environment, and refresh agent
discovery after installing a provider or changing the remote PATH. Discovery
resolves native executables and `.cmd`/`.bat` wrappers; arguments containing
newlines or exceeding Windows command-line limits need the provider's native
executable instead. An SSH disconnect stops the remote process tree, and a
reconnect resumes from the provider's session history.

Workspace paths may use drive-qualified paths such as `C:\Users\me\project`
or UNC paths such as `\\server\share\project`. Network shares still require
access from the SSH account. WSL reached through its own Linux SSH endpoint
remains a separate POSIX environment with Linux paths and provider installations.
A Windows server's own connector is installed by `overtchat setup`. Pairing a
standalone connector to another server supports Linux and macOS only; reach
other Windows PCs as SSH hosts.

### Coding-agent providers and connector operation

Hermes uses its native ACP interface. Install and configure Hermes on the
connector machine or SSH target, then verify `hermes acp --version` and
`hermes acp --check`. If ACP dependencies or credentials are missing, follow
the [Hermes ACP setup guide](https://hermes-agent.nousresearch.com/docs/user-guide/features/acp/)
and run `hermes model` on that host. Refresh agent discovery in OvertChat and
select Hermes when creating a workspace session. Its existing configuration,
memory, skills, tools and credentials remain on the execution host. Hermes
CLI/gateway history is not shown.

The web app and connector must speak the same connector protocol;
`overtchat update` updates both together. For a standalone connector,
**Settings → Connections** shows an upgrade command when a newer one is
available.

Use `/reload` in an idle Agent Connections conversation to replace the displayed
history with the agent's current native branch, including changes made outside
OvertChat. This can drop older rows the agent has already compacted away. Page
refreshes and connector restarts keep the displayed history.

The connector journal is SQLite with WAL, at the `connector-<id>.state.json`
path. A restart keeps unacknowledged events, so never delete connector state to
clear a backlog. If the disk is full, stop the connector before freeing space,
and never delete the journal, its WAL, or the canonical histories. If delivery
keeps failing, include the `[connector:delivery]` log lines with the startup
diagnostics; they carry sizes and status codes, not content.

For a consistent journal backup, stop the connector service and run:

```sh
overtchat-connector journal-backup --destination /absolute/path/to/new-snapshot
```

The destination must be new. SQLite backups include committed WAL data and are
verified with `integrity_check`; copying only the main database file can miss
committed events. The standalone upgrade command from **Settings →
Connections** takes this backup first and restores it if the upgrade fails;
`overtchat update` replaces only the executable and takes no backup. Back up
the canonical timeline and process-ledger directories separately while stopped.

To restore a snapshot by hand, stop the connector, delete the `-wal` and `-shm`
files beside the state file, then put the snapshot in its place; otherwise
SQLite replays the old WAL onto it. Do not recover by downgrading: connectors
from before the SQLite journal cannot read it.

The connector records its OpenCode and Hermes helper processes in
`<state-file>.processes/` and cleans up leftovers after a restart, locally or
over the original SSH alias once that host is reachable. Back up this directory
with the connector state.

### Turn change snapshots

After each agent turn in a Git workspace, the Host Connector records which
files the turn changed and how many lines it added and removed. It does this by
snapshotting the working tree before the first prompt and after every turn, and
comparing consecutive snapshots, so changes made by commands and formatters
count like edits, and work that was already uncommitted before the turn does
not.

A snapshot is a commit under `refs/overtchat/turns/<session>/<n>` in the
workspace's repository (the parent repository, for a worktree). It is built in
a scratch index: the working tree, the index, branches, `HEAD`, and stashes are
never touched, and nothing is pushed. Snapshots do appear in views that list
every ref, such as `git log --all`. Files matched by `.gitignore` are left out;
other untracked files are stored in the repository's object database, so keep
large generated files ignored.

Snapshots run with Git and Node.js on the machine that holds the workspace. A
folder that is not a repository, a sparse checkout, or an ignored workspace
directory shows no changes. A snapshot that takes longer than 30 seconds stops
snapshotting for that session until it is reopened.

Removing a workspace or connection from OvertChat deletes its sessions'
snapshots. To remove every snapshot from a repository by hand:

```sh
git for-each-ref --format='delete %(refname)' refs/overtchat | git update-ref --stdin
```

### Workspace terminals

Web and desktop agent workspaces have a terminal panel: one shared shell per
workspace, opened in its directory through the Host Connector, on the connector
machine or over the workspace's SSH alias. POSIX targets use their login shell.
Windows SSH targets open Windows PowerShell and need an OpenSSH server with
ConPTY support (Windows 10 / Server 2019 or newer); local shells on a Windows
connector use PowerShell 7 (`pwsh`) when it is on PATH. Some Windows OpenSSH
versions report exit code 0 even when the shell fails; read the terminal's
output in that case. The mobile apps have no terminal.

Closing the panel, refreshing, or briefly losing the connection leaves the shell
running, but shells do not survive connector restarts, host restarts, or a
broken SSH session; use a host-side multiplexer when you need that. Stopping a
workspace or connection also ends its shells, and a connector runs at most 32.
Terminal
output is not stored in agent history or the connector journal.

Terminal traffic uses a WebSocket through the same server origin at
`/api/agent-terminals/socket`. Reverse proxies must forward WebSocket upgrades
there, with idle timeouts longer than the 15-second heartbeat. The server's
internal relay listens on loopback port 14717; do not publish it. The relay is
process-local, so a deployment must use one web server process. Set
`OVERTCHAT_DISABLE_AGENT_TERMINAL=1` in the connector service environment and
restart it to disable terminals.

Host Connector releases bundle Node.js and the native PTY module, so the
connector host needs no Node installation. Runtimes live under
`~/.local/lib/overtchat/connector/` (on Windows,
`%LOCALAPPDATA%\Programs\OvertChat\connector`) behind the launcher
`~/.local/bin/overtchat-connector`, and setup and update prune the ones nothing
references. Do not remove a runtime directory that the current launcher or an
upgrade rollback file references.

### Local model thinking controls

OvertChat does not probe a local model's chat template to guess its thinking
switch. The chat thinking selector uses the model catalog's levels until an
administrator configures them.

For vLLM, llama.cpp, SGLang, and custom Chat Completions models, open
**Settings → Models**, edit the model, and set **Thinking → Levels** to
**Custom**. Start from a preset:

- **enable_thinking** or **thinking**: On/Off through
  `chat_template_kwargs`, for templates with a boolean switch.
- **reasoning_effort**: low, medium, and high.
- **None**: hides the thinking selector.

**Request fields** holds one JSON entry per level (`on`, `off`, `minimal`,
`low`, `medium`, `high`, `xhigh`, or `max`). OvertChat merges the chosen
level's entry into the request body as a JSON Merge Patch: objects merge,
`null` removes a field, and other values replace it. Configure both `on` and
`off`, or at least one effort level. With effort levels, `on` is offered only
when it is the default. Set **Default level** to what the server does when no
thinking field is sent; chat preselects it and marks it as the default.

For vLLM and llama.cpp, **Check with server** renders the prompt template once
per level without generating. vLLM uses its render endpoint and falls back to
`/tokenize`; llama.cpp uses `/apply-template`. The check reports levels that
render the same prompt, fields the server rejects, and which level matches a
request without thinking fields. It cannot see fields the server applies
outside the template. Custom levels survive model re-detection; select
**Automatic** to return to catalog or saved levels.

## Code execution

Code execution lets tool-calling models run Python on a chat's files: analyze
spreadsheets, make charts, edit images, and create documents such as Word or
PDF files. Each run happens in a separate sandbox container without internet
access and returns the files it writes as downloads. Choose one image:

- Standard (`sandbox`): Python data, chart, image and document libraries, with CJK fonts (about 600 MB).
- Full (`sandbox-full`): also pandoc, LibreOffice, OCR and ffmpeg (about 2 GB).

Guided installations choose this in `overtchat setup`, which also generates the
token the app and sandbox share; `overtchat update` keeps the sandbox current.
For a manually managed checkout, set `OVERTCHAT_SANDBOX_URL=http://sandbox:8080`
in `.env`, optionally a random `SANDBOX_TOKEN`, then start the profile and
recreate the app:

```sh
docker compose --profile sandbox up -d
```

The sandbox needs the capabilities listed in `compose.yml` to switch each run to
a fresh unprivileged user. Without them it refuses runs, and models are not
offered code execution. Web, desktop and mobile clients show each run's code,
output and returned files.

## Gmail and Google Calendar

People on your server can connect their own Google account under **Settings →
Tools → Connectors**, for Gmail, Google Calendar, or both. Google has each
server sign people in through its own Google Cloud OAuth client, so an
administrator creates one first:

1. In the [Google Cloud console](https://console.cloud.google.com/), create a
   project and enable the **Gmail API** and the **Google Calendar API**.
2. Open **Google Auth Platform** and configure the consent screen with the
   **External** audience. An app name and contact address are enough.
3. Under **Data access**, add the scopes
   `https://www.googleapis.com/auth/gmail.modify` and
   `https://www.googleapis.com/auth/calendar`.
4. Under **Audience**, leave the publishing status on **Testing** and add the
   Google address of each person who will connect under **Test users**. Google
   blocks everyone else.
5. Under **Clients**, create an OAuth client of type **Desktop app** and copy
   its client ID and secret.
6. In OvertChat, choose **Set up** on the Google connector and enter both.

Each person then chooses **Connect**, picks Gmail, Google Calendar or both,
signs in on Google's page, and allows access. Google sends their browser to a
`http://localhost` address that cannot be reached; they copy that address back
into OvertChat to finish. The sign-in returns through the person's own browser,
so it works however the server is reached, including a LAN address.

One sign-in covers whatever the person picked. A permission they leave
unticked on Google's page is left out and the rest connects. **Change access**,
or **Add** beside a connector that was left out, signs in again with a new
choice; Google has no way to widen or narrow a sign-in in place.

With Gmail on, tool-calling models can search and read mail and attachments,
change labels (archive, trash, spam), and write emails. A model cannot send
mail: an email it writes shows in the chat with a **Send** button and goes out
only when the person presses it. **Sending → Without asking** in Settings →
Tools gives models a tool that sends at once. Nothing checks that a model uses
it only when asked, and mail it reads can try to talk it into sending, so each
person chooses for their own mailbox; the choice resets when a different
Google account signs in.

With Google Calendar on, models can list, add, change and delete events.
Deleting an event the person organizes cancels it for its guests, and nothing
enforces confirmation the way the **Send** button does for mail. OvertChat does
not ask Google to email guests an invitation.

Nothing is deleted for good: mail and events go to Google's trash for 30 days.
Mail and events a model reads are saved with that chat and left out of shared
links.

Google ends every sign-in made through an app in testing after seven days. The
connector then shows **Sign-in ended**, and the person chooses **Reconnect**
and signs in again. Until they do, a model asked about their mail or calendar
tells them where to reconnect.

- Google warns that it has not verified the app; continue past the warning.
  Someone who is not a test user sees "Access blocked" instead, until their
  address is added in step 4. A project can list up to 100 test users.
- A Google Workspace organization can choose the **Internal** audience in
  step 2 instead. Its members need no test-user entry and keep their sign-in,
  but only accounts in that organization can connect.
- Publishing the app also removes the weekly sign-in, but Google requires a
  public homepage and privacy policy before it allows that.
- A work or school Google account may be blocked by its organization, and
  accounts in Google's Advanced Protection Program cannot connect.
- Each person's grant is stored in the OvertChat database and never sent to a
  browser. **Disconnect** withdraws it at Google. If Google ends a grant, for
  example after a password change, the connector asks that person to reconnect.
- Entering a different client ID disconnects everyone until they sign in
  again. Removing Google access deletes every Google connection.

## Scheduled tasks

Everyone with an account can have OvertChat run a prompt on a schedule, from
the **Scheduled** page or by asking in a chat. Each run opens a new chat. The
server keeps the schedule, so nothing needs to be open for a task to run, but
the server itself must be running at that time:

- A repeating task whose time passed more than 15 minutes ago, for example
  during an update or while the host was off, is recorded as missed and waits
  for its next time. A one-time task still runs when the server is back.
- Times are wall-clock times in the time zone saved on the task, and follow its
  daylight-saving changes.
- A person can have 10 tasks switched on at a time, and a task runs at most
  hourly. The server carries out three runs at once and stops a run after 30
  minutes. A task is switched off after five failed scheduled runs in a row, or
  at once when its model is removed; the Scheduled page says why. The page keeps
  90 days of runs. The chats themselves stay until they are deleted.
- A run can search the web, run code, and read the person's connected Gmail and
  Google Calendar, like a chat they start themselves. It never sends email: a
  message it writes waits in the chat as a card to send, even when the account
  allows sending without asking.
- Runs use the same models and provider credentials as the person's chats, so
  they add to that provider's usage.

Run one app container against a database. Two servers sharing one database would
not run a task twice, but each would count its own three runs at a time.

## Share with your family

Add accounts under **Settings → Users → Add user**, then share their login
details and your server's LAN or HTTPS URL. With OvertChat Cloud, the
`overtchat.app` address works for them anywhere. Everyone uses the enabled models
with their own chats and projects. Only the first account uses public signup;
administrators create subsequent accounts.

## Shared chat links

**Share chat** creates a public link to a snapshot of a saved conversation.
Anyone who can reach your server and has the link can read it without an
account, including its attachments, generated images, reasoning and tool
results; system instructions and account settings are excluded. Later messages
stay private until **Update link**, and **Unshare** or deleting the chat
disables the link. Review and revoke links under **Settings → Data → Shared
chats** on web and desktop.

Links use the server's configured public address (`BETTER_AUTH_URL`, or the
`overtchat.app` address with Cloud), so a LAN-only or VPN-only server's links
work only on that network. Shared files stay in the upload store while a
snapshot references them, so a backup needs the upload directory as well as the
database (see [Logs and backup](#logs-and-backup)).

Public reads are rate limited per link and per server process, without trusting
forwarding headers, and over-limit requests get HTTP 429 with `Retry-After`.
Put a proxy limit in front of a large public deployment.

## Desktop

The desktop app connects to your existing OvertChat server. It does not install
the server or run models locally. First install or update the server using the
manager above, then choose your platform on the
[downloads page](https://overtchat.com/downloads/). The
[release log](https://overtchat.com/releases/) also lists archives, checksums,
and previous versions. Drafts and prereleases are not listed there.
The app checks that the server is new enough before loading your chats and
says when the server or app needs updating.

The connection screen finds a server on the same computer by itself; for a
server on another computer, enter its address. Public hostnames without a
scheme use HTTPS; local names such as `gaming-pc` or `server.local`, and IP
addresses, use HTTP. Enter the full `https://` or `http://` URL to override
this. If loading fails after connecting, use **Try again** or **Change server**.

### macOS desktop

Choose `mac-arm64.dmg` for Apple Silicon or `mac-x64.dmg` for Intel. Open the
downloaded DMG, drag **overtchat** to Applications, and launch it from there.
Published Mac downloads are Developer ID signed and notarized. ZIP downloads
are also available for each architecture.

Sign in with your existing account. When macOS first asks for access to
**overtchat Safe Storage**, choose **Always Allow** to retain
sign-in across launches. Allow microphone access when using voice features.
Use **Change Server** in the app menu to connect to another installation.

### Linux desktop

Linux downloads support **x64**. Use the `.deb` on Debian/Ubuntu, including
Ubuntu 24.04, or the `.rpm` on Fedora:

```sh
sudo apt install ./overtchat-X.Y.Z-linux-x64.deb
# Fedora instead:
sudo dnf install ./overtchat-X.Y.Z-linux-x64.rpm
```

Replace the version in these filenames with your downloaded release. Launch
**overtchat** from the application menu or run `overtchat-desktop` as your
regular user. The existing `overtchat` command manages the server.

AppImage and tar.gz downloads require working unprivileged user/network
namespaces. Check with `unshare --user --map-root-user --net true`. If your
system blocks them, use the native package; do not disable the sandbox with
`--no-sandbox`. Ubuntu 24.04's default AppArmor policy can block portable builds.

For AppImage, make the file executable and launch it:

```sh
chmod +x overtchat-linux-x64.AppImage
./overtchat-linux-x64.AppImage
```

If mounting is unavailable, add `--appimage-extract-and-run`. The sandbox
requirements still apply. For tar.gz, extract the archive and run its
`overtchat-desktop` executable. Portable formats do not install menu entries.

Saved sign-in requires GNOME Secret Service or KDE Wallet. Without a usable
credential store, sign in again after quitting; the app keeps your session only
until you quit.

### Windows desktop

Windows **x64** uses `overtchat-X.Y.Z-windows-x64.exe`, a per-user installer.
Windows 11 is the validated target; Windows ARM64 is not shipped. Download the
EXE from [Downloads](https://overtchat.com/downloads/) or the matching desktop
GitHub release, run it, then open **overtchat** from the Start menu. No Node.js,
Docker, or administrator privileges are needed for the desktop client.
Enter your existing server address and sign in. It does not install a server,
Host Connector, or local models.

Initial Windows builds are unsigned. SmartScreen can display **Windows protected
your PC**. Verify the download source before using **More info → Run anyway**,
if offered. Smart App Control and organization policies may block unsigned apps
entirely; use the web client when installation is blocked. Do not disable Windows
security protections to install the app.

Saved sign-in uses Windows DPAPI for the current account. Enable microphone
access for desktop apps in Windows privacy settings when using voice. Uninstall
through **Settings → Apps → Installed apps**; uninstall preserves the settings in
`%APPDATA%\overtchat` so reinstalling can restore your server and sign-in.
Sign out first if you do not want the saved session retained.

### Desktop updates

Installed macOS, Windows EXE, Linux AppImage, `.deb`, and `.rpm` builds check for
updates by themselves. The download icon next to your sidebar profile
downloads one in the background, then offers **Update and restart**; quitting
does not install it. Linux package updates may prompt for administrator
authentication. Keep AppImages in a writable location.

The separate server icon opens update instructions and appears for administrators.
`overtchat update` updates the server stack. A desktop update requiring a newer
server waits until the server is updated; ask its administrator if needed.

Tar archive installations update manually. For these, or to recover from an
update failure, verify downloads against the release's SHA-256 checksum file,
quit the app, and replace it or install the newer package. Settings and saved
sign-in are kept. Windows ARM64 and Linux ARM64 downloads are not yet available.

## Mobile

Install from [Google Play](https://play.google.com/store/apps/details?id=com.overtchat.mobile)
or the [App Store](https://apps.apple.com/us/app/overtchat/id6812165221), enter
your server URL, and sign in. Use an address reachable from the phone;
`localhost` refers to the phone itself.

### Sideload an APK (Android)

1. Open [Releases](https://github.com/yoloyash/overtchat/releases) and choose the
   newest **`mobile-v*`** release (`v*` releases are for the server).
2. Download and open `overtchat-v<version>.apk`. Allow installation from your
   browser or file manager if prompted.

Repeat for updates; sideloaded builds do not auto-update.

## Update or adopt an existing installation

`overtchat update` prints the component version changes and updates the CLI,
app, selected services, and managed connector while preserving data. Rerun it
if interrupted. `overtchat update --check` only reports available versions and
does not require Docker; add `--json` for structured output.

Once the new stack is healthy, setup and update remove the images this
installation no longer uses: older versions of OvertChat's own images, and the
images of bundled services that were replaced or turned off. Docker keeps any
image a container still uses, and no other image on the host is touched.

Agent Connections are optional. If their prerequisites or connector
installation fail, interactive setup/update offers **Retry** or **Finish without
Agent Connections for now**; the rest of the installation finishes either way.
Without a terminal, or with `setup --defaults`, setup and update finish the rest
and then exit with an error. `overtchat status` reports **setup pending**, and
the next setup or update retries. To stop managing Agent Connections, choose
**Set up later** at **Install Agent Connections?**; this does not uninstall an
existing service.

**Automatically check for updates?** in setup turns release notifications in the
administrator account menu on or off. The app contacts overtchat.com to check;
install updates with `overtchat update`.

To adopt a standard existing `overtchat-app` container, run `overtchat setup`.
It preserves the data mount, port, auth secret, and standard SearXNG settings,
and verifies a database snapshot before migrating. It also adopts manually
paired connectors. For stopped stacks, setup can recover one Compose data
volume; if several are found, start the intended stack first. Back up custom
or source installations before migrating to the managed layout.

## Manage and troubleshoot

Running `overtchat` shows command help and, for a managed installation, its
status. Every command supports `--help`.

- `overtchat version` prints the CLI version; `overtchat version --all` reports
  every selected component's running and configured versions.
- `overtchat status` shows container health, app readiness, connector
  connectivity, native speech readiness, the access URL, and storage paths.
- `version` and `status` support `--json`.
- `overtchat stop`, `overtchat start`, and `overtchat restart` act on every
  container service you selected. Stopping keeps containers, data, and
  settings, and the stack stays stopped across host restarts until
  `overtchat start`; `overtchat setup` and `overtchat update` also start it.
  `start` and `restart` wait until the app is ready. The Host Connector and
  native Apple speech are host services and keep running; the connector
  reconnects once the app is back.

## Logs and backup

```sh
overtchat logs --tail 100             # all selected container services
overtchat logs app --follow
overtchat logs connector --follow    # systemd journal or macOS log files
overtchat logs speech --follow       # native Apple speech
overtchat logs install --tail 100     # setup/update phases and failure diagnostics
```

Service names are `app`, `redis`, `search`, `tts`, `stt`, `voice`, `sandbox`,
`connector`, `speech`, and `install`. Container and speech logs require a saved installation;
connector and installation logs are available even if setup failed before saving
its configuration. Log output may contain application data; review it before
sharing.

The private `~/.config/overtchat/install.log` records setup and update phases,
failures, and a short connector service log excerpt, with credentials and
connector tokens redacted. Unattended runs do not prompt for sudo; without
permission, Agent Connections remain pending.

For an installation problem, include your OS, the setup/update command, its final
error or warning, `overtchat status`, and `overtchat logs install --tail 100`.
For connector startup failures, also include `overtchat logs connector --tail 50`.

```sh
docker logs -f overtchat-app
docker logs -f overtchat-voice  # when installed

# Snapshot the live database and copy it to the host
docker exec overtchat-app node -e '
const db = new (require("better-sqlite3"))("/app/data/chat.db");
db.backup("/app/data/backup.db").then(() => db.close()).catch(error => {
  console.error(error); process.exitCode = 1; db.close();
});
'
docker cp overtchat-app:/app/data/backup.db ./backup.db

# Attachments, generated images and shared files live beside the database
docker cp overtchat-app:/app/data/uploads ./uploads
```

Configuration is in `~/.config/overtchat`; generated stack files and service
data are in `~/.local/share/overtchat`. Use the manager to change configuration;
setup and updates may replace manual edits to generated files.

A `307` redirect to login is normal. For login loops or port conflicts, run
`overtchat setup` and correct the public URL or port.

## Manual source Compose configuration

Use this section when you manage Compose directly from a source checkout.
The repository `.env.example` documents optional settings for that workflow.
For guided installations, change these settings with `overtchat setup`; the
manager generates its own environment files.

For a manually managed checkout, set `BETTER_AUTH_URL` to the browser address,
`APP_PORT` to the published port, and `APP_BIND_ADDRESS` to `127.0.0.1` for local
access or `0.0.0.0` for network access. `EXTRA_TRUSTED_ORIGINS` accepts additional
browser addresses separated by commas. Include the scheme and port.

The source Compose defaults publish port 4718 on all interfaces but configure
authentication for `http://localhost:4718`. To use a LAN IP or domain, set the
browser address accordingly and recreate the app container. Changing the auth
address does not change which network interfaces listen. Use the guided manager
for automatic coordination of these settings.

The source Compose file passes the `OIDC_*` variables from `.env` to the app;
see [Sign in with an identity provider](#sign-in-with-an-identity-provider).
With [Minimal Compose](#minimal-compose), uncomment them in the file.

For manual Compose, `DISABLE_UPDATE_CHECK=true` disables release notifications.
Guided installations expose this preference in `overtchat setup`.

[Development setup](development.md) · [Release process](release.md)
