#!/bin/sh
set -eu

repository="yoloyash/overtchat"
connector_version="0.24.0"
server=""
pair_code=""
connector_name=""
allow_insecure_http="false"
link_port=""
upgrade="false"
# A directory that already holds the release files, for a machine that cannot
# download them.
release_directory="${OVERTCHAT_CONNECTOR_RELEASE_DIRECTORY:-}"

usage() {
  echo "Usage:" >&2
  echo "  install-connector.sh --server URL --pair-code CODE [--name NAME] [--allow-insecure-http] [--link-port PORT]" >&2
  echo "  install-connector.sh --upgrade" >&2
}

while [ "$#" -gt 0 ]; do
  case "$1" in
    --pair-code)
      [ "$#" -ge 2 ] || { usage; exit 2; }
      pair_code=$2
      shift 2
      ;;
    --server)
      [ "$#" -ge 2 ] || { usage; exit 2; }
      server=$2
      shift 2
      ;;
    --name)
      [ "$#" -ge 2 ] || { usage; exit 2; }
      connector_name=$2
      shift 2
      ;;
    --allow-insecure-http)
      allow_insecure_http="true"
      shift
      ;;
    --link-port)
      # Passed by the Host Connector that installs this one over SSH: the
      # loopback port it forwards to the server.
      [ "$#" -ge 2 ] || { usage; exit 2; }
      link_port=$2
      shift 2
      ;;
    --upgrade)
      upgrade="true"
      shift
      ;;
    *)
      usage
      exit 2
      ;;
  esac
done

if [ "$upgrade" = "true" ]; then
  [ -z "$server" ] && [ -z "$pair_code" ] && [ -z "$connector_name" ] && [ "$allow_insecure_http" = "false" ] && [ -z "$link_port" ] || {
    usage
    exit 2
  }
else
  [ -n "$server" ] && [ -n "$pair_code" ] || { usage; exit 2; }
fi
case "$link_port" in
  *[!0-9]*) usage; exit 2 ;;
esac
case "$(uname -s)" in
  Linux) platform="linux"; checksum_command="sha256sum"; service_command="systemctl" ;;
  Darwin) platform="darwin"; checksum_command="shasum"; service_command="launchctl" ;;
  *) echo "The OvertChat Host Connector supports Linux and macOS." >&2; exit 1 ;;
esac

checksum() {
  if [ "$platform" = "darwin" ]; then shasum -a 256 "$1"; else sha256sum "$1"; fi
}

launch_domain="gui/$(id -u)"
launch_service="$launch_domain/com.overtchat.connector"
launch_plist="${HOME:?}/Library/LaunchAgents/com.overtchat.connector.plist"
stopped_pid=""

service_active() {
  if [ "$platform" = "darwin" ]; then
    launchctl print "$launch_service" 2>/dev/null | grep -q 'state = running'
  else
    systemctl --user is-active --quiet overtchat-connector.service
  fi
}

service_stop() {
  if [ "$platform" = "darwin" ]; then
    stopped_pid=""
    if service_details=$(launchctl print "$launch_service" 2>/dev/null); then
      stopped_pid=$(printf '%s\n' "$service_details" | awk '$1 == "pid" && $2 == "=" { print $3; exit }')
      launchctl bootout "$launch_service"
    fi
  else
    systemctl --user stop overtchat-connector.service
  fi
}

service_start() {
  if [ "$platform" = "darwin" ]; then
    launchctl enable "$launch_service" && launchctl bootstrap "$launch_domain" "$launch_plist"
  else
    systemctl --user start overtchat-connector.service
  fi
}

case "$(uname -m)" in
  x86_64|amd64) architecture="amd64" ;;
  aarch64|arm64) architecture="arm64" ;;
  *)
    echo "Unsupported CPU architecture: $(uname -m)" >&2
    exit 1
    ;;
esac

for command in awk cp curl sed tar "$checksum_command" install "$service_command"; do
  command -v "$command" >/dev/null 2>&1 || {
    echo "Required command not found: $command" >&2
    exit 1
  }
done

wait_for_stable_service() {
  attempts=0
  active_streak=0
  while [ "$attempts" -lt 15 ]; do
    attempts=$((attempts + 1))
    if service_active; then
      active_streak=$((active_streak + 1))
      if [ "$active_streak" -ge 3 ]; then
        return 0
      fi
    else
      active_streak=0
    fi
    [ "$attempts" -ge 15 ] || sleep 1
  done
  return 1
}

wait_for_stopped_service() {
  attempts=0
  while [ "$attempts" -lt 15 ]; do
    if [ "$platform" = "darwin" ]; then
      if ! launchctl print "$launch_service" >/dev/null 2>&1 &&
        { [ -z "$stopped_pid" ] || ! kill -0 "$stopped_pid" 2>/dev/null; }; then
        return 0
      fi
    elif ! service_active; then
      return 0
    fi
    attempts=$((attempts + 1))
    [ "$attempts" -ge 15 ] || sleep 1
  done
  return 1
}

if [ "$upgrade" = "true" ]; then
  if [ "$platform" = "linux" ]; then
    unit_definition=$(systemctl --user cat overtchat-connector.service 2>/dev/null) || {
      echo "The existing overtchat-connector.service user service was not found." >&2
      echo "Set up the connector from OvertChat Settings -> Connections first." >&2
      exit 1
    }
    expected_exec_start="ExecStart=\"${HOME:?}/.local/bin/overtchat-connector\" \"run\""
    unit_exec_start=$(printf '%s\n' "$unit_definition" | sed -n '/^[[:space:]]*ExecStart=/p')
    [ "$unit_exec_start" = "$expected_exec_start" ] || {
      echo "The connector service does not use the installer-managed Host Connector command." >&2
      echo "Back up custom service state manually before upgrading." >&2
      exit 1
    }
    effective_exec_start=$(
      systemctl --user show overtchat-connector.service \
        --property=ExecStart --value
    ) || {
      echo "Unable to inspect the connector service command." >&2
      exit 1
    }
    case "$effective_exec_start" in
      "{ path=${HOME:?}/.local/bin/overtchat-connector ; argv[]=${HOME:?}/.local/bin/overtchat-connector run ; "*) ;;
      *)
        echo "The connector service's effective command is not installer-managed." >&2
        echo "Back up custom service state manually before upgrading." >&2
        exit 1
        ;;
    esac
    case "$unit_definition" in
      *Environment=*|*EnvironmentFile=*)
        echo "The connector service has a custom environment that this upgrader cannot safely inspect." >&2
        echo "Back up custom service state manually before upgrading." >&2
        exit 1
        ;;
    esac
    service_manager_environment=$(systemctl --user show-environment) || {
      echo "Unable to inspect the systemd user service environment." >&2
      exit 1
    }
    case "$service_manager_environment" in
      *OVERTCHAT_CONNECTOR_CONFIG=*|*OVERTCHAT_CONNECTOR_STATE=*|*OVERTCHAT_CONNECTOR_TIMELINES=*|*OVERTCHAT_CONNECTOR_LOCK=*)
        echo "The systemd user manager has custom Host Connector paths." >&2
        echo "Back up those custom paths manually before upgrading." >&2
        exit 1
        ;;
    esac
  else
    launchctl print "$launch_domain" >/dev/null 2>&1 || {
      echo "Log in to the macOS desktop and retry as that user without sudo." >&2
      exit 1
    }
    [ "$(plutil -extract ProgramArguments.0 raw -o - "$launch_plist")" = "${HOME:?}/.local/bin/overtchat-connector" ] &&
      [ "$(plutil -extract ProgramArguments.1 raw -o - "$launch_plist")" = "run" ] &&
      ! plutil -extract ProgramArguments.2 raw -o - "$launch_plist" >/dev/null 2>&1 || {
      echo "The connector LaunchAgent does not use the installer-managed command." >&2
      exit 1
    }
    if plutil -extract Program raw -o - "$launch_plist" >/dev/null 2>&1 ||
      plutil -extract RootDirectory raw -o - "$launch_plist" >/dev/null 2>&1; then
      echo "The connector LaunchAgent has a custom execution environment." >&2
      exit 1
    fi
    environment_keys=$(plutil -extract EnvironmentVariables xml1 -o - "$launch_plist" |
      sed -n 's/.*<key>\(.*\)<\/key>.*/\1/p')
    [ "$environment_keys" = "PATH" ] || {
      echo "The LaunchAgent has a custom environment; back up its state manually before upgrading." >&2
      exit 1
    }
    if loaded_service=$(launchctl print "$launch_service" 2>/dev/null); then
      loaded_program=$(printf '%s\n' "$loaded_service" | sed -n 's/^[[:space:]]*program = //p')
      loaded_arguments=$(printf '%s\n' "$loaded_service" | awk '
        /^[[:space:]]*arguments = \{/ { in_arguments=1; next }
        in_arguments && /^[[:space:]]*\}/ { exit }
        in_arguments { sub(/^[[:space:]]*/, ""); print }
      ')
      [ "$loaded_program" = "${HOME:?}/.local/bin/overtchat-connector" ] &&
        [ "$loaded_arguments" = "$(printf '%s\nrun' "${HOME:?}/.local/bin/overtchat-connector")" ] || {
        echo "The running LaunchAgent command is not installer-managed." >&2
        exit 1
      }
      case "$loaded_service" in
        *OVERTCHAT_CONNECTOR_CONFIG*|*OVERTCHAT_CONNECTOR_STATE*|*OVERTCHAT_CONNECTOR_TIMELINES*|*OVERTCHAT_CONNECTOR_LOCK*)
          echo "The running LaunchAgent has custom Host Connector paths." >&2
          exit 1
          ;;
      esac
    fi
    # Only the PATH captured by the installer is supported by this upgrader.
    for key in OVERTCHAT_CONNECTOR_CONFIG OVERTCHAT_CONNECTOR_STATE OVERTCHAT_CONNECTOR_TIMELINES OVERTCHAT_CONNECTOR_LOCK; do
      if plutil -extract "EnvironmentVariables.$key" raw -o - "$launch_plist" >/dev/null 2>&1 ||
        [ -n "$(launchctl getenv "$key")" ]; then
        echo "The LaunchAgent has custom Host Connector paths; back them up manually before upgrading." >&2
        exit 1
      fi
    done
  fi
  [ "${OVERTCHAT_CONNECTOR_CONFIG+x}" != "x" ] &&
    [ "${OVERTCHAT_CONNECTOR_STATE+x}" != "x" ] &&
    [ "${OVERTCHAT_CONNECTOR_TIMELINES+x}" != "x" ] &&
    [ "${OVERTCHAT_CONNECTOR_LOCK+x}" != "x" ] || {
      echo "Remove local OVERTCHAT_CONNECTOR_* path overrides before upgrading." >&2
      exit 1
    }

  connector_config="${HOME:?}/.config/overtchat/connector.json"
  [ -f "$connector_config" ] || {
    echo "No existing Host Connector pairing was found at $connector_config." >&2
    echo "Set up the connector from OvertChat Settings -> Connections first." >&2
    exit 1
  }

  connector_id=$(
    sed -n 's/.*"connectorId"[[:space:]]*:[[:space:]]*"\([A-Za-z0-9_-][A-Za-z0-9_-]*\)".*/\1/p' \
      "$connector_config"
  )
  case "$connector_id" in
    ""|*[!A-Za-z0-9_-]*)
      echo "Unable to read a safe connectorId from $connector_config." >&2
      exit 1
      ;;
  esac
  [ "${#connector_id}" -le 128 ] || {
    echo "The connectorId in $connector_config is too long." >&2
    exit 1
  }

  connector_state="${HOME:?}/.config/overtchat/connector-$connector_id.state.json"
fi

asset_base="overtchat-connector-$platform-$architecture"
release_url="https://github.com/$repository/releases/download/connector-v$connector_version"
temporary_directory=$(mktemp -d)
staged_install_path=""
previous_stage_path=""
state_stage_path=""
upgrade_transaction_active="false"
upgrade_had_state="false"
upgrade_service_stopped="false"
binary_backup_ready="false"
binary_may_have_changed="false"
state_backup_ready="false"
state_may_have_changed="false"
payload_directory=""
payload_in_use="false"

rollback_upgrade() {
  [ "$upgrade_transaction_active" = "true" ] || return 0
  upgrade_transaction_active="false"
  trap '' HUP INT TERM
  if [ "$state_may_have_changed" = "true" ] ||
    [ "$binary_may_have_changed" = "true" ]; then
    service_stop >/dev/null 2>&1 &&
      wait_for_stopped_service || return 1
  fi
  if [ "$state_may_have_changed" = "true" ]; then
    # A restored standalone snapshot must never replay WAL from the failed
    # upgrade. The service is stopped and verified above before removing these.
    rm -f "$connector_state-wal" "$connector_state-shm" || return 1
    if [ "$upgrade_had_state" = "true" ] &&
      [ "$state_backup_ready" = "true" ]; then
      mv -f "$state_backup_path" "$connector_state" || return 1
    elif [ "$upgrade_had_state" = "false" ]; then
      rm -f "$connector_state" || return 1
    else
      return 1
    fi
  elif [ "$state_backup_ready" = "true" ]; then
    rm -f "$state_backup_path" || return 1
  fi
  if [ "$binary_may_have_changed" = "true" ]; then
    if [ "$binary_backup_ready" = "true" ]; then
      mv -f "$previous_path" "$install_path" || return 1
      payload_in_use="false"
    else
      return 1
    fi
  elif [ "$binary_backup_ready" = "true" ]; then
    rm -f "$previous_path" || return 1
  fi
  if [ "$upgrade_service_stopped" = "true" ] &&
    service_start &&
    wait_for_stable_service; then
    upgrade_service_stopped="false"
    return 0
  fi
  return 1
}

cleanup() {
  if [ "$upgrade_transaction_active" = "true" ]; then
    rollback_upgrade ||
      echo "Rollback did not return the previous Host Connector to a stable running state." >&2
  fi
  rm -rf "$temporary_directory"
  [ -z "$staged_install_path" ] || rm -f "$staged_install_path"
  [ -z "$previous_stage_path" ] || rm -f "$previous_stage_path"
  [ -z "$state_stage_path" ] || rm -f "$state_stage_path"
  if [ "$payload_in_use" = "false" ] && [ -n "$payload_directory" ]; then
    rm -rf "$payload_directory"
  fi
}

trap cleanup EXIT
trap 'exit 1' HUP INT TERM

fetch_release_file() {
  if [ -n "$release_directory" ]; then
    cp "$release_directory/$1" "$2"
  else
    curl --proto '=https' --tlsv1.2 -fsSLo "$2" "$release_url/$1"
  fi
}

fetch_release_file connector-checksums.txt "$temporary_directory/checksums.txt"

# Older releases contain a standalone executable; new releases contain their
# Node runtime and native modules in a checksummed archive.
asset="$asset_base.tar.gz"
if ! awk -v asset="$asset" '$2 == asset || $2 == "*" asset { found=1 } END { exit !found }' \
    "$temporary_directory/checksums.txt"; then
  asset="$asset_base"
fi
fetch_release_file "$asset" "$temporary_directory/$asset"

expected=$(
  awk -v asset="$asset" '$2 == asset || $2 == "*" asset { print $1; exit }' \
    "$temporary_directory/checksums.txt"
)
[ -n "$expected" ] || {
  echo "The release checksum for $asset is missing." >&2
  exit 1
}
actual=$(checksum "$temporary_directory/$asset" | awk '{ print $1 }')
[ "$actual" = "$expected" ] || {
  echo "The Host Connector download failed checksum verification." >&2
  exit 1
}

install_directory="${HOME:?}/.local/bin"
install_path="$install_directory/overtchat-connector"
mkdir -p "$install_directory"

candidate="$temporary_directory/$asset"
if [ "$asset" = "$asset_base.tar.gz" ]; then
  tar -tzf "$candidate" > "$temporary_directory/members"
  awk '
    $0 !~ /^overtchat-connector(\/|$)/ || $0 ~ /(^|\/)\.\.(\/|$)/ { exit 1 }
  ' "$temporary_directory/members" || {
    echo "The Host Connector archive contains an invalid path." >&2
    exit 1
  }
  tar -tvzf "$candidate" | awk 'substr($0,1,1) != "-" && substr($0,1,1) != "d" { exit 1 }' || {
    echo "The Host Connector archive contains unsupported links or special files." >&2
    exit 1
  }
  payload_parent="${HOME:?}/.local/lib/overtchat/connector"
  mkdir -p "$payload_parent"
  payload_directory=$(mktemp -d "$payload_parent/$connector_version.XXXXXX")
  chmod 700 "$payload_directory"
  tar -xzf "$candidate" -C "$payload_directory"
  payload_launcher="$payload_directory/overtchat-connector/overtchat-connector"
  [ -x "$payload_launcher" ] && [ -x "$payload_directory/overtchat-connector/bin/node" ] || {
    echo "The Host Connector archive is missing its launcher or runtime." >&2
    exit 1
  }
  [ "$("$payload_launcher" version)" = "$connector_version" ] || {
    echo "The Host Connector package failed its version check." >&2
    exit 1
  }
  # A stable command points to an immutable payload. Rollback restores this
  # small launcher (or the legacy binary) without modifying a running runtime.
  quoted_payload=$(printf '%s' "$payload_launcher" | sed "s/'/'\\\\''/g")
  candidate="$temporary_directory/launcher"
  {
    printf '%s\n' '#!/bin/sh' 'set -eu' 'export OVERTCHAT_CONNECTOR_LAUNCHER="$0"'
    printf 'exec %s "$@"\n' "'$quoted_payload'"
  } > "$candidate"
  chmod 755 "$candidate"
fi
candidate_checksum=$(checksum "$candidate" | awk '{ print $1 }')

if [ "$upgrade" = "true" ]; then
  previous_path="$install_path.previous"
  state_backup_path="$connector_state.previous"
  had_state="false"

  [ -f "$install_path" ] || {
    echo "The existing Host Connector binary was not found at $install_path." >&2
    exit 1
  }
  [ ! -e "$previous_path" ] || {
    echo "A Host Connector binary rollback file already exists at $previous_path." >&2
    echo "Move it aside after checking whether it came from an interrupted upgrade." >&2
    exit 1
  }
  [ ! -e "$connector_state" ] || [ -f "$connector_state" ] || {
    echo "The Host Connector state path is not a regular file: $connector_state" >&2
    exit 1
  }
  [ ! -e "$state_backup_path" ] || {
    echo "A Host Connector state rollback file already exists at $state_backup_path." >&2
    echo "Move it aside after checking whether it contains state from an interrupted upgrade." >&2
    exit 1
  }

  staged_install_path=$(mktemp "$install_directory/.overtchat-connector.new.XXXXXX")
  install -m 0755 "$candidate" "$staged_install_path"
  staged_actual=$(checksum "$staged_install_path" | awk '{ print $1 }')
  [ "$staged_actual" = "$candidate_checksum" ] || {
    echo "The staged Host Connector failed checksum verification." >&2
    exit 1
  }

  upgrade_service_stopped="true"
  upgrade_transaction_active="true"
  if ! service_stop; then
    echo "Unable to stop the existing Host Connector safely; nothing was upgraded." >&2
    exit 1
  fi
  wait_for_stopped_service || {
    echo "The existing Host Connector did not stop; nothing was upgraded." >&2
    exit 1
  }

  previous_stage_path=$(
    mktemp "$install_directory/.overtchat-connector.previous.XXXXXX"
  ) || {
    echo "Unable to stage the existing Host Connector binary for rollback." >&2
    exit 1
  }
  if ! cp -p "$install_path" "$previous_stage_path" ||
    ! mv -f "$previous_stage_path" "$previous_path"; then
    echo "Unable to back up the existing Host Connector binary; nothing was upgraded." >&2
    exit 1
  fi
  previous_stage_path=""
  binary_backup_ready="true"

  if [ -f "$connector_state" ]; then
    state_stage_path=$(mktemp "$connector_state.previous.XXXXXX") || {
      echo "Unable to stage the Host Connector state for rollback." >&2
      exit 1
    }
    # VACUUM INTO requires a new destination. The downloaded binary snapshots
    # either legacy JSON or SQLite, including committed rows still in its WAL.
    rm -f "$state_stage_path" || exit 1
    if ! "$staged_install_path" journal-backup --destination "$state_stage_path" ||
      ! mv -f "$state_stage_path" "$state_backup_path"; then
      echo "Unable to back up the Host Connector state; nothing was upgraded." >&2
      exit 1
    fi
    state_stage_path=""
    had_state="true"
    state_backup_ready="true"
  fi
  upgrade_had_state=$had_state

  state_may_have_changed="true"
  if ! "$staged_install_path" preflight; then
    echo "The new Host Connector could not safely open the existing pairing and state." >&2
    if rollback_upgrade; then
      echo "The previous Host Connector and its state were restored and restarted." >&2
    else
      echo "Rollback did not return the previous Host Connector to a stable running state." >&2
    fi
    exit 1
  fi

  # Both paths are in install_directory, so promotion is one atomic rename.
  binary_may_have_changed="true"
  payload_in_use="true"
  if ! mv -f "$staged_install_path" "$install_path"; then
    echo "Unable to promote the new Host Connector binary." >&2
    exit 1
  fi
  staged_install_path=""

  start_succeeded="false"
  if service_start; then
    start_succeeded="true"
  fi

  service_active="false"
  if [ "$start_succeeded" = "true" ] && wait_for_stable_service; then
    service_active="true"
  fi

  if [ "$service_active" = "true" ]; then
    upgrade_transaction_active="false"
    rm -f "$previous_path"
    [ "$had_state" = "false" ] || rm -f "$state_backup_path"
    # Runtimes of earlier releases, which no launcher points to any more.
    if [ -n "$payload_directory" ]; then
      for runtime in "${payload_directory%/*}"/[0-9]*.[0-9]*.[0-9]*.??????; do
        [ -d "$runtime" ] && [ "$runtime" != "$payload_directory" ] || continue
        rm -rf "$runtime"
      done
    fi
    echo "OvertChat Host Connector upgraded to $connector_version. The existing pairing was preserved."
  else
    echo "The upgraded Host Connector did not start." >&2
    if rollback_upgrade; then
      echo "The previous Host Connector and its state were restored and restarted." >&2
    else
      echo "Rollback did not return the previous Host Connector to a stable running state." >&2
    fi
    exit 1
  fi
else
  install -m 0755 "$candidate" "$install_path"
  payload_in_use="true"
  set -- --server "$server" --pair-code "$pair_code"
  [ -z "$connector_name" ] || set -- "$@" --name "$connector_name"
  [ "$allow_insecure_http" = "false" ] || set -- "$@" --allow-insecure-http
  [ -z "$link_port" ] || set -- "$@" --link-port "$link_port"
  "$install_path" install "$@"
fi

if [ "$upgrade" = "false" ] && [ "$platform" = "linux" ] && command -v loginctl >/dev/null 2>&1; then
  linger=$(loginctl show-user "$(id -un)" -p Linger --value 2>/dev/null || true)
  if [ "$linger" != "yes" ] && ! loginctl enable-linger "$(id -un)" >/dev/null 2>&1; then
    echo "Warning: enable user lingering to keep the connector running after logout:" >&2
    echo "  sudo loginctl enable-linger $(id -un)" >&2
  fi
fi

if [ "$upgrade" = "false" ]; then
  echo "OvertChat Host Connector installed."
fi
