#!/usr/bin/env bash
# ExllamaWebui installer/launcher — the sole installer. Safe to re-run.
# Windows: run inside Git Bash (PowerShell/cmd unsupported).
set -euo pipefail

LOG_PREFIX="[ExllamaWebui]"
log() { printf '%s %s\n' "$LOG_PREFIX" "$*"; }
die() { printf '%s ERROR: %s\n' "$LOG_PREFIX" "$*" >&2; exit 1; }

# ---- Piped bootstrap (`curl ... | bash`) ----
# Under a pipe BASH_SOURCE is empty: clone (or update) the repo into the suite
# dir, then re-exec the in-repo installer with the original arguments. The
# re-exec'd script reads from a file, so stdin stays free for /dev/tty prompts.
if [ -z "${BASH_SOURCE[0]:-}" ]; then
  SUITE_DIR="$PWD/exllamawebui"
  ORIG_ARGS=()
  [ $# -gt 0 ] && ORIG_ARGS=("$@")
  while [ $# -gt 0 ]; do
    case "$1" in
      --install-dir) [ $# -ge 2 ] || die "--install-dir requires a value"; SUITE_DIR="$2"; shift 2 ;;
      --install-dir=*) SUITE_DIR="${1#*=}"; shift ;;
      *) shift ;;
    esac
  done
  command -v git >/dev/null 2>&1 || die "Git is required for the one-liner. Install Git (https://git-scm.com/downloads) or download the repo zip and run ./install.sh from it."
  if [ -d "$SUITE_DIR/ExllamaWebui/.git" ]; then
    git -C "$SUITE_DIR/ExllamaWebui" pull --ff-only || log "Could not update ExllamaWebui (local changes?); using the existing checkout"
  else
    log "Downloading ExllamaWebui into $SUITE_DIR/ExllamaWebui"
    git clone https://github.com/emretuna/exllamawebui.git "$SUITE_DIR/ExllamaWebui" || die "git clone failed"
  fi
  if [ "${#ORIG_ARGS[@]}" -gt 0 ]; then
    exec bash "$SUITE_DIR/ExllamaWebui/install.sh" "${ORIG_ARGS[@]}"
  else
    exec bash "$SUITE_DIR/ExllamaWebui/install.sh"
  fi
fi

usage() {
  cat <<'EOF'
Usage: ./install.sh [options]

  --method native|docker|docker-all
                             How it runs (default: config.toml or native)
                               native     = no Docker (TabbyAPI venv + dashboard on this PC)
                               docker     = TabbyAPI in Docker, dashboard on this PC
                               docker-all = TabbyAPI and dashboard in Docker
  --gpu-lib cu12|cu13|rocm   GPU library (rocm: Linux only)
  --rocm-targets "<gfx...>"  ROCm gfx targets (required for Docker + ROCm)
  --host H                   Bind host for TabbyAPI and the dashboard (default 127.0.0.1)
  --api-port N               TabbyAPI API port: clients such as SillyTavern connect
                             to this (1024-65535, default 5000)
  --webui-port N             Dashboard port: http://localhost:<port> (default 5173)
  --api-key K                TabbyAPI api key (default: config.toml, else generated at install)
  --admin-key K              TabbyAPI admin key for the dashboard (default: config.toml,
                             else generated at install)
  --docker-source pinned|published
                             Docker image: build pinned source or published ghcr.io image
  --install-dir DIR          Suite dir (default: parent of this ExllamaWebui clone;
                             ./exllamawebui when piped)
  --yes                      Accept all defaults, install prerequisites without asking
  --no-launch                Install/build only, do not launch or open browser
  --launch-only              Only (re)render configs and launch (used by start.sh)
  --delete-incomplete-model NAME
                             Delete tabbyAPI/models/NAME if it is an incomplete download
                             (no top-level .safetensors weight files); asks first unless --yes
  --reconfigure              Re-ask questions instead of config.toml values
  -h, --help                 Show this help

Choices are stored in <suite>/config.toml: flag > config.toml > default.
Edit that file, then run ./start.sh to apply.
EOF
}

# ---- OS detection ----
if [ -n "${MSYSTEM:-}" ]; then
  OS=windows
else
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*|Windows_NT*) OS=windows ;;
  Darwin) die "macOS is not supported: ExLlamaV3 has no macOS build. Use Windows (Git Bash) or Linux." ;;
  Linux) OS=linux ;;
  *) die "Unsupported OS: $(uname -s)" ;;
esac
fi

refresh_windows_path() {
  [ "$OS" = windows ] || return 0
  case ":$PATH:" in *":/c/Program Files/nodejs:"*) ;; *) export PATH="/c/Program Files/nodejs:$PATH" ;; esac
  case ":$PATH:" in *":/c/Program Files/Git/cmd:"*) ;; *) export PATH="/c/Program Files/Git/cmd:$PATH" ;; esac
  hash -r 2>/dev/null || true
}
refresh_windows_path

# ---- Suite / script dirs ----
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SUITE_DIR="$(dirname "$SCRIPT_DIR")"

# ---- Flags ----
F_METHOD=""; F_GPU_LIB=""; F_ROCM_TARGETS=""; F_HOST=""; F_API_PORT=""; F_WEBUI_PORT=""
F_API_KEY=""; F_ADMIN_KEY=""; F_DOCKER_SOURCE=""; F_LAUNCH=""
ASSUME_YES=0; LAUNCH_ONLY=0; RECONFIGURE=0; INSTALL_DIR=""; DELETE_MODEL=""
while [ $# -gt 0 ]; do
  case "$1" in
    --method) [ $# -ge 2 ] || { usage >&2; exit 2; }; F_METHOD="$2"; shift 2 ;;
    --method=*) F_METHOD="${1#*=}"; shift ;;
    --gpu-lib) [ $# -ge 2 ] || { usage >&2; exit 2; }; F_GPU_LIB="$2"; shift 2 ;;
    --gpu-lib=*) F_GPU_LIB="${1#*=}"; shift ;;
    --rocm-targets) [ $# -ge 2 ] || { usage >&2; exit 2; }; F_ROCM_TARGETS="$2"; shift 2 ;;
    --rocm-targets=*) F_ROCM_TARGETS="${1#*=}"; shift ;;
    --host) [ $# -ge 2 ] || { usage >&2; exit 2; }; F_HOST="$2"; shift 2 ;;
    --host=*) F_HOST="${1#*=}"; shift ;;
    --api-port) [ $# -ge 2 ] || { usage >&2; exit 2; }; F_API_PORT="$2"; shift 2 ;;
    --api-port=*) F_API_PORT="${1#*=}"; shift ;;
    --backend-port) [ $# -ge 2 ] || { usage >&2; exit 2; }; F_API_PORT="$2"; shift 2 ;; # legacy alias
    --backend-port=*) F_API_PORT="${1#*=}"; shift ;;
    --webui-port) [ $# -ge 2 ] || { usage >&2; exit 2; }; F_WEBUI_PORT="$2"; shift 2 ;;
    --webui-port=*) F_WEBUI_PORT="${1#*=}"; shift ;;
    --api-key) [ $# -ge 2 ] || { usage >&2; exit 2; }; F_API_KEY="$2"; shift 2 ;;
    --api-key=*) F_API_KEY="${1#*=}"; shift ;;
    --admin-key) [ $# -ge 2 ] || { usage >&2; exit 2; }; F_ADMIN_KEY="$2"; shift 2 ;;
    --admin-key=*) F_ADMIN_KEY="${1#*=}"; shift ;;
    --docker-source) [ $# -ge 2 ] || { usage >&2; exit 2; }; F_DOCKER_SOURCE="$2"; shift 2 ;;
    --docker-source=*) F_DOCKER_SOURCE="${1#*=}"; shift ;;
    --install-dir) [ $# -ge 2 ] || { usage >&2; exit 2; }; INSTALL_DIR="$2"; shift 2 ;;
    --install-dir=*) INSTALL_DIR="${1#*=}"; shift ;;
    --yes) ASSUME_YES=1; shift ;;
    --no-launch) F_LAUNCH=0; shift ;;
    --launch-only) LAUNCH_ONLY=1; shift ;;
    --reconfigure) RECONFIGURE=1; shift ;;
    --delete-incomplete-model) [ $# -ge 2 ] || { usage >&2; exit 2; }; DELETE_MODEL="$2"; shift 2 ;;
    --delete-incomplete-model=*) DELETE_MODEL="${1#*=}"; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown flag: $1" >&2; usage >&2; exit 2 ;;
  esac
done

[ -n "$INSTALL_DIR" ] && SUITE_DIR="$INSTALL_DIR"
mkdir -p "$SUITE_DIR/logs"
SUITE_DIR="$(cd "$SUITE_DIR" && pwd)"
CONFIG_FILE="$SUITE_DIR/config.toml"

# Legacy remembered-choices file is replaced by config.toml.
if [ -f "$SUITE_DIR/.exllamawebui-install.env" ]; then
  rm -f "$SUITE_DIR/.exllamawebui-install.env"
  log "Replaced .exllamawebui-install.env with config.toml"
fi

# ---- Helpers ----
valid_port() { case "$1" in ''|*[!0-9]*) return 1 ;; esac; [ "$1" -ge 1024 ] && [ "$1" -le 65535 ]; }
valid_rocm() { [[ "$1" =~ ^gfx[0-9a-f]{3,4}(,\ ?gfx[0-9a-f]{3,4})*$ ]]; }

toml_get() { # toml_get FILE SECTION KEY -> value ("" when absent)
  awk -v s="$2" -v k="$3" '
    /^[[:space:]]*(#|$)/ { next }
    /^\[/ { sec=$0; sub(/^\[[[:space:]]*/, "", sec); sub(/[[:space:]]*\].*$/, "", sec); next }
    sec==s && $0 ~ "^[[:space:]]*"k"[[:space:]]*=" {
      v=$0; sub(/^[^=]*=[[:space:]]*/, "", v)
      if (v ~ /^"/) { sub(/^"/, "", v); sub(/"[[:space:]]*(#.*)?$/, "", v) }
      else { sub(/[[:space:]]*(#).*$/, "", v); gsub(/[[:space:]]+$/, "", v) }
      print v; exit }' "$1"
}

is_tty() { [ -t 0 ]; }

can_prompt() { # interactive answers possible (stdin tty, or /dev/tty under a pipe)
  [ "$ASSUME_YES" -eq 0 ] || return 1
  if [ -t 0 ]; then return 0; fi
  ( exec 0</dev/tty ) 2>/dev/null
}

ask_choice() { # ask_choice "prompt" "default" -> stdout answer
  local prompt="$1" def="$2" ans=""
  if [ "$ASSUME_YES" -eq 0 ]; then
    if [ -t 0 ]; then
      read -r -p "$LOG_PREFIX $prompt [$def] " ans || ans=""
    else
      read -r -p "$LOG_PREFIX $prompt [$def] " ans </dev/tty 2>/dev/null || ans=""
    fi
    [ -z "$ans" ] && ans="$def"
  else
    ans="$def"
  fi
  printf '%s' "$ans"
}

ask_yn_install() { # ask_yn_install "X" -> 0 install, 1 skip  (--yes installs)
  local what="$1" ans=""
  if [ "$ASSUME_YES" -eq 1 ]; then return 0; fi
  if [ -t 0 ]; then
    read -r -p "$LOG_PREFIX Install $what now? [Y/n] " ans || ans=""
  else
    read -r -p "$LOG_PREFIX Install $what now? [Y/n] " ans </dev/tty 2>/dev/null || ans=""
  fi
  case "$ans" in n|N|no|NO) return 1 ;; *) return 0 ;; esac
}

# One-shot maintenance: remove a stranded partial download folder so the model can be
# re-downloaded. Refuses anything that contains weight files or escapes models/.
if [ -n "$DELETE_MODEL" ]; then
  case "$DELETE_MODEL" in
    ''|.*|*/*|*\\*) die "Invalid --delete-incomplete-model: '$DELETE_MODEL' (expected a single folder name under tabbyAPI/models/)" ;;
  esac
  TARGET="$SUITE_DIR/tabbyAPI/models/$DELETE_MODEL"
  [ -d "$TARGET" ] || die "No such model folder: $TARGET"
  _found=""
  for _f in "$TARGET"/*.safetensors; do [ -e "$_f" ] && _found="$_f" && break; done
  if [ -n "$_found" ]; then
    die "Refusing to delete $TARGET: it contains .safetensors weight files (not an incomplete download). Delete it manually in Explorer if you really mean to."
  fi
  SIZE_HUMAN="$(du -sh "$TARGET" 2>/dev/null | cut -f1)"
  log "Incomplete model folder: $TARGET ($SIZE_HUMAN, no .safetensors weight files)"
  if [ "$ASSUME_YES" -eq 0 ]; then
    ans=""
    if [ -t 0 ]; then
      read -r -p "$LOG_PREFIX Delete this incomplete folder? [y/N] " ans || ans=""
    else
      read -r -p "$LOG_PREFIX Delete this incomplete folder? [y/N] " ans </dev/tty 2>/dev/null || ans=""
    fi
    case "$ans" in y|Y|yes|YES) ;; *) die "Aborted (folder kept)." ;; esac
  fi
  rm -rf -- "$TARGET" || die "Failed to delete $TARGET"
  [ ! -e "$TARGET" ] || die "Folder still exists after delete attempt: $TARGET"
  log "Deleted incomplete folder $TARGET. Re-download the model from the dashboard (Add from Hugging Face)."
  exit 0
fi

wait_health() { # wait_health port seconds -> 0 healthy
  local port="$1" limit="$2" waited=0
  while [ "$waited" -le "$limit" ]; do
    if curl -fsS "http://127.0.0.1:$port/health" >/dev/null 2>&1; then return 0; fi
    [ "$waited" -ge "$limit" ] && break
    sleep 5; waited=$((waited + 5))
  done
  return 1
}

wait_webui() { # wait_webui port seconds -> 0 answering
  local port="$1" limit="$2" waited=0
  while [ "$waited" -le "$limit" ]; do
    if curl -fsS "http://127.0.0.1:$port/" >/dev/null 2>&1; then return 0; fi
    [ "$waited" -ge "$limit" ] && break
    sleep 2; waited=$((waited + 2))
  done
  return 1
}

# ---- compat.json (pinned backend) ----
COMPAT="$SCRIPT_DIR/compat.json"
[ -f "$COMPAT" ] || die "compat.json not found next to install.sh ($COMPAT)"
PINNED_COMMIT="$(sed -n 's/.*"commit"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$COMPAT" | head -1)"
BACKEND_REPO="$(sed -n 's/.*"repository"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$COMPAT" | head -1)"
[ -n "$PINNED_COMMIT" ] && [ -n "$BACKEND_REPO" ] || die "compat.json missing tabbyapi.commit/repository"
log "Pinned TabbyAPI commit: $PINNED_COMMIT"

# ---- config.toml values (missing/invalid entries fall through to defaults) ----
CONFIG_EXISTS=0
C_METHOD=""; C_GPU=""; C_ROCM=""; C_DOCKER_SRC=""; C_HOST=""; C_API_PORT=""; C_WEBUI_PORT=""
C_API_KEY=""; C_ADMIN_KEY=""; C_LAUNCH_RAW=""
if [ -f "$CONFIG_FILE" ]; then
  CONFIG_EXISTS=1
  C_METHOD="$(toml_get "$CONFIG_FILE" install method 2>/dev/null || true)"
  C_GPU="$(toml_get "$CONFIG_FILE" install gpu_lib 2>/dev/null || true)"
  C_ROCM="$(toml_get "$CONFIG_FILE" install rocm_targets 2>/dev/null || true)"
  C_DOCKER_SRC="$(toml_get "$CONFIG_FILE" install docker_source 2>/dev/null || true)"
  C_HOST="$(toml_get "$CONFIG_FILE" tabbyapi host 2>/dev/null || true)"
  C_API_PORT="$(toml_get "$CONFIG_FILE" tabbyapi port 2>/dev/null || true)"
  C_WEBUI_PORT="$(toml_get "$CONFIG_FILE" webui port 2>/dev/null || true)"
  C_API_KEY="$(toml_get "$CONFIG_FILE" tabbyapi api_key 2>/dev/null || true)"
  C_ADMIN_KEY="$(toml_get "$CONFIG_FILE" tabbyapi admin_key 2>/dev/null || true)"
  C_LAUNCH_RAW="$(toml_get "$CONFIG_FILE" install launch 2>/dev/null || true)"
fi
# Sanitized config values (invalid -> "" so the default applies and write-back fixes the file).
C_METHOD_SAN=""; case "$C_METHOD" in native|docker|docker-all) C_METHOD_SAN="$C_METHOD" ;; esac
C_GPU_SAN=""; case "$C_GPU" in cu12|cu13|rocm) C_GPU_SAN="$C_GPU" ;; esac
C_DOCKER_SAN=""; case "$C_DOCKER_SRC" in pinned|published) C_DOCKER_SAN="$C_DOCKER_SRC" ;; esac
C_HOST_SAN=""; case "$C_HOST" in ''|*[!A-Za-z0-9._-]*) ;; *) C_HOST_SAN="$C_HOST" ;; esac
C_API_PORT_SAN=""; valid_port "${C_API_PORT:-}" && C_API_PORT_SAN="$C_API_PORT"
C_WEBUI_PORT_SAN=""; valid_port "${C_WEBUI_PORT:-}" && C_WEBUI_PORT_SAN="$C_WEBUI_PORT"
C_LAUNCH_INT=""; case "$C_LAUNCH_RAW" in true) C_LAUNCH_INT=1 ;; false) C_LAUNCH_INT=0 ;; esac

DEF_GPU=cu12
if [ "$OS" = linux ] && [ -e /dev/kfd ]; then DEF_GPU=rocm; fi

# ---- Prompts (only when config.toml is absent or --reconfigure; flags skip their prompt) ----
DO_PROMPTS=0
if [ "$ASSUME_YES" -eq 0 ] && { [ "$CONFIG_EXISTS" -eq 0 ] || [ "$RECONFIGURE" -eq 1 ]; }; then
  DO_PROMPTS=1
fi

P_METHOD=""; P_GPU=""; P_API_PORT=""; P_WEBUI_PORT=""; P_ADMIN_KEY=""; P_LAUNCH=""
if [ "$DO_PROMPTS" -eq 1 ]; then
  if [ -z "$F_METHOD" ]; then
    def_m=1
    case "${C_METHOD_SAN:-native}" in docker) def_m=2 ;; docker-all) def_m=3 ;; esac
    tries=0
    while :; do
      echo "$LOG_PREFIX How should it run? [1] No Docker (recommended)  [2] TabbyAPI in Docker, dashboard on this PC  [3] TabbyAPI and dashboard in Docker"
      a="$(ask_choice 'Method (1/2/3)' "$def_m")"
      case "$a" in
        1|native) P_METHOD=native; break ;;
        2|docker) P_METHOD=docker; break ;;
        3|docker-all) P_METHOD=docker-all; break ;;
        *) log "Invalid method: $a (enter 1, 2 or 3)"
           tries=$((tries + 1)); [ "$tries" -ge 5 ] || can_prompt || { P_METHOD="${C_METHOD_SAN:-native}"; break; }
           [ "$tries" -lt 10 ] || { P_METHOD="${C_METHOD_SAN:-native}"; break; } ;;
      esac
    done
  fi
  if [ -z "$F_GPU_LIB" ]; then
    def_gpu="${C_GPU_SAN:-$DEF_GPU}"
    tries=0
    while :; do
      a="$(ask_choice 'GPU library (cu12|cu13|rocm)' "$def_gpu")"
      case "$a" in cu12|cu13|rocm) P_GPU="$a"; break ;;
        *) log "Invalid GPU library: $a"
           tries=$((tries + 1)); [ "$tries" -ge 10 ] && { P_GPU="$def_gpu"; break; }
           can_prompt || { P_GPU="$def_gpu"; break; } ;;
      esac
    done
  fi
  prov_api="${F_API_PORT:-${C_API_PORT_SAN:-5000}}"
  if [ -z "$F_API_PORT" ]; then
    def_api="${C_API_PORT_SAN:-5000}"
    tries=0
    while :; do
      a="$(ask_choice 'TabbyAPI API port: clients such as SillyTavern connect to this' "$def_api")"
      if valid_port "$a"; then P_API_PORT="$a"; prov_api="$a"; break; fi
      log "Invalid port: $a (need integer 1024-65535)"
      tries=$((tries + 1)); [ "$tries" -ge 10 ] && { P_API_PORT="$def_api"; prov_api="$def_api"; break; }
      can_prompt || { P_API_PORT="$def_api"; prov_api="$def_api"; break; }
    done
  fi
  if [ -z "$F_WEBUI_PORT" ]; then
    def_web="${C_WEBUI_PORT_SAN:-5173}"
    tries=0
    while :; do
      a="$(ask_choice 'Dashboard port: open http://localhost:<port> in your browser' "$def_web")"
      if valid_port "$a" && [ "$a" != "$prov_api" ]; then P_WEBUI_PORT="$a"; break; fi
      if [ "$a" = "$prov_api" ]; then log "Dashboard port must differ from the API port ($prov_api)"; else log "Invalid port: $a (need integer 1024-65535)"; fi
      tries=$((tries + 1))
      if [ "$tries" -ge 10 ] || ! can_prompt; then
        P_WEBUI_PORT="$def_web"; [ "$P_WEBUI_PORT" != "$prov_api" ] || P_WEBUI_PORT=5173
        [ "$P_WEBUI_PORT" != "$prov_api" ] || die "API port and dashboard port must differ (both $prov_api)"
        break
      fi
    done
  fi
  if [ -z "$F_ADMIN_KEY" ]; then
    P_ADMIN_KEY="$(ask_choice 'Admin key for the dashboard (Enter = generate a random key)' '')"
  fi
  if [ -z "$F_LAUNCH" ]; then
    def_launch=Y; [ "${C_LAUNCH_INT:-1}" = 0 ] && def_launch=n
    a="$(ask_choice 'Open the dashboard when done?' "$def_launch")"
    case "$a" in n|N|no|NO) P_LAUNCH=0 ;; *) P_LAUNCH=1 ;; esac
  fi
fi

# ---- Resolution: flag > prompt > config.toml > default ----
METHOD="${F_METHOD:-${P_METHOD:-${C_METHOD_SAN:-native}}}"
GPU_LIB="${F_GPU_LIB:-${P_GPU_LIB:-${C_GPU_SAN:-$DEF_GPU}}}"
ROCM_TARGETS="${F_ROCM_TARGETS:-${C_ROCM:-}}"
DOCKER_SOURCE="${F_DOCKER_SOURCE:-${C_DOCKER_SAN:-pinned}}"
HOST_CFG="${F_HOST:-${C_HOST_SAN:-127.0.0.1}}"
API_PORT="${F_API_PORT:-${P_API_PORT:-${C_API_PORT_SAN:-5000}}}"
WEBUI_PORT="${F_WEBUI_PORT:-${P_WEBUI_PORT:-${C_WEBUI_PORT_SAN:-5173}}}"
CFG_API_KEY="${F_API_KEY:-${C_API_KEY:-}}"
CFG_ADMIN_KEY="${F_ADMIN_KEY:-${P_ADMIN_KEY:-${C_ADMIN_KEY:-}}}"
# Persisted launch preference (prompt/config/default); --no-launch overrides this run only,
# so a later ./start.sh still launches.
LAUNCH_CFG=1
[ -n "$C_LAUNCH_INT" ] && LAUNCH_CFG="$C_LAUNCH_INT"
[ -n "$P_LAUNCH" ] && LAUNCH_CFG="$P_LAUNCH"
case "$LAUNCH_CFG" in 1) LAUNCH_CFG_BOOL=true ;; 0) LAUNCH_CFG_BOOL=false ;; *) LAUNCH_CFG=1; LAUNCH_CFG_BOOL=true ;; esac
LAUNCH="$LAUNCH_CFG"
[ -n "$F_LAUNCH" ] && LAUNCH="$F_LAUNCH"

case "$METHOD" in native|docker|docker-all) ;; *) die "Invalid --method: $METHOD (expected native|docker|docker-all)" ;; esac
case "$GPU_LIB" in cu12|cu13|rocm) ;; *) die "Invalid --gpu-lib: $GPU_LIB" ;; esac
case "$DOCKER_SOURCE" in pinned|published) ;; *) die "Invalid --docker-source: $DOCKER_SOURCE" ;; esac
case "$HOST_CFG" in ''|*[!A-Za-z0-9._-]*) die "Invalid --host: $HOST_CFG" ;; esac
valid_port "$API_PORT" || die "Invalid API port: $API_PORT (need integer 1024-65535)"
valid_port "$WEBUI_PORT" || die "Invalid dashboard port: $WEBUI_PORT (need integer 1024-65535)"
[ "$API_PORT" != "$WEBUI_PORT" ] || die "API port and dashboard port must differ (both $API_PORT)"
case "$CFG_API_KEY" in *'"'*|*'#'*) die "api_key must not contain \" or # in config.toml/flags" ;; esac
case "$CFG_ADMIN_KEY" in *'"'*|*'#'*) die "admin_key must not contain \" or # in config.toml/flags" ;; esac

# ROCm + Docker needs Linux and explicit gfx targets.
if [ "$METHOD" != native ] && [ "$GPU_LIB" = rocm ]; then
  if [ "$OS" != linux ]; then
    log "WARNING: ROCm Docker needs Linux (/dev/kfd); this is $OS."
    if [ "$DO_PROMPTS" -eq 1 ] && can_prompt; then
      a="$(ask_choice 'Switch to native method? [Y/n]' 'Y')"
      case "$a" in n|N) die "ROCm Docker requires Linux; aborting." ;; esac
      METHOD=native
    else
      die "ROCm Docker requires Linux; aborting."
    fi
  fi
  if [ "$METHOD" != native ]; then
    tries=0
    while ! valid_rocm "$ROCM_TARGETS"; do
      [ -n "$ROCM_TARGETS" ] && log "Invalid ROCm targets: $ROCM_TARGETS"
      tries=$((tries + 1))
      if [ "$DO_PROMPTS" -eq 1 ] && can_prompt && [ "$tries" -le 10 ]; then
        ROCM_TARGETS="$(ask_choice 'ROCm gfx targets (e.g. gfx1100 or gfx1100,gfx1201)' '')"
      else
        die "Docker ROCm requires --rocm-targets matching gfx[0-9a-f]{3,4} (or set rocm_targets in config.toml)"
      fi
    done
  fi
fi

API_HOST="$HOST_CFG"
[ "$HOST_CFG" = 0.0.0.0 ] && API_HOST=127.0.0.1

# ---- config.toml write-back (generated keys are never written back) ----
write_config_toml() { # $1 dest
  cat > "$1" <<EOF
# ExllamaWebui suite config. Edit, then run ./start.sh (or ./install.sh) to apply.
# More TabbyAPI options: tabbyAPI/config.yml · detailed settings: the dashboard's Admin pages.

[tabbyapi]
port = $API_PORT          # API port: what clients (SillyTavern, apps, scripts) connect to
host = "$HOST_CFG"   # "0.0.0.0" = reachable from other devices on your network
api_key = "$CFG_API_KEY"         # empty = the random key generated at install (see tabbyAPI/api_tokens.yml)
admin_key = "$CFG_ADMIN_KEY"       # empty = generated at install; the dashboard signs in with it

[webui]
port = $WEBUI_PORT          # dashboard: http://localhost:<port>

[install]
method = "$METHOD"    # "native" = no Docker · "docker" = TabbyAPI in Docker, dashboard on this PC · "docker-all" = both in Docker
gpu_lib = "$GPU_LIB"     # "cu12" | "cu13" | "rocm" (rocm: Linux only)
rocm_targets = "$ROCM_TARGETS"    # rocm only, e.g. "gfx1100" or "gfx1100,gfx1201"; required for Docker + rocm
docker_source = "$DOCKER_SOURCE"   # "pinned" = build the tested TabbyAPI commit · "published" = ghcr.io image
launch = $LAUNCH_CFG_BOOL        # open the dashboard after install/start
EOF
}

CONFIG_DIFF=0
if [ "$CONFIG_EXISTS" -eq 1 ]; then
  [ "$METHOD" != "${C_METHOD:-}" ] && CONFIG_DIFF=1
  [ "$GPU_LIB" != "${C_GPU:-}" ] && CONFIG_DIFF=1
  [ "$ROCM_TARGETS" != "${C_ROCM:-}" ] && CONFIG_DIFF=1
  [ "$DOCKER_SOURCE" != "${C_DOCKER_SRC:-}" ] && CONFIG_DIFF=1
  [ "$HOST_CFG" != "${C_HOST:-}" ] && CONFIG_DIFF=1
  [ "$API_PORT" != "${C_API_PORT:-}" ] && CONFIG_DIFF=1
  [ "$WEBUI_PORT" != "${C_WEBUI_PORT:-}" ] && CONFIG_DIFF=1
  [ "$CFG_API_KEY" != "${C_API_KEY:-}" ] && CONFIG_DIFF=1
  [ "$CFG_ADMIN_KEY" != "${C_ADMIN_KEY:-}" ] && CONFIG_DIFF=1
  [ "$LAUNCH_CFG_BOOL" != "${C_LAUNCH_RAW:-}" ] && CONFIG_DIFF=1
fi
if [ "$CONFIG_EXISTS" -eq 0 ] || [ "$RECONFIGURE" -eq 1 ] || [ "$CONFIG_DIFF" -eq 1 ]; then
  write_config_toml "$CONFIG_FILE"
  log "Wrote $CONFIG_FILE"
fi

# start.sh (idempotent)
cat > "$SUITE_DIR/start.sh" <<'EOF'
#!/usr/bin/env bash
# Starts TabbyAPI + the ExllamaWebui dashboard using config.toml (edit it, then re-run).
exec "$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)/ExllamaWebui/install.sh" --launch-only "$@"
EOF
chmod 755 "$SUITE_DIR/start.sh"

log "Method: $METHOD · GPU: $GPU_LIB · API: http://$API_HOST:$API_PORT · dashboard: http://localhost:$WEBUI_PORT"

# ---- Suite runtime-config.js (dashboard API URL default + detected PC specs) ----
# The installer runs on the machine that serves the models, so probe it here:
# the dashboard uses these specs for model recommendations with zero user input.
json_escape() { printf '%s' "$1" | sed 's/[[:space:]]*$//; s/\\/\\\\/g; s/"/\\"/g' | tr -d '\r'; }

detect_runtime_specs() { # echoes a JS object literal body (no braces) or "" when nothing detected
  local gpu_name="" vram_bytes=0 cpu_name="" ram_bytes=0 cores=0 line name mib out l1 l2
  if command -v nvidia-smi >/dev/null 2>&1; then
    while IFS= read -r line; do
      [ -n "$line" ] || continue
      name="$(printf '%s' "${line%,*}" | sed 's/[[:space:]]*$//')"
      mib="$(printf '%s' "${line##*,}" | tr -d ' \r')"
      case "$mib" in ''|*[!0-9]*) continue ;; esac
      [ -z "$gpu_name" ] && gpu_name="$name"
      vram_bytes=$((vram_bytes + mib * 1048576))
    done <<EOF2
$(nvidia-smi --query-gpu=name,memory.total --format=csv,noheader,nounits 2>/dev/null)
EOF2
  fi
  if [ "$vram_bytes" -eq 0 ] && command -v rocm-smi >/dev/null 2>&1; then
    out="$(rocm-smi --showmeminfo vram 2>/dev/null | awk -F': ' '/VRAM Total/{s+=$2} END{print s+0}')"
    case "$out" in ''|*[!0-9]*) ;; *) [ "$out" -gt 0 ] && { vram_bytes="$out"; gpu_name="AMD GPU (ROCm)"; } ;; esac
  fi
  case "$OS" in
    linux)
      cpu_name="$(sed -n 's/^model name[[:space:]]*:[[:space:]]*//p' /proc/cpuinfo 2>/dev/null | head -1)"
      out="$(awk '/^MemTotal:/ {print $2 * 1024}' /proc/meminfo 2>/dev/null)"
      case "$out" in ''|*[!0-9]*) ;; *) ram_bytes="$out" ;; esac
      cores="$(nproc 2>/dev/null || echo 0)"
      ;;
    windows)
      if command -v powershell.exe >/dev/null 2>&1; then
        out="$(powershell.exe -NoProfile -Command '$c=Get-CimInstance Win32_Processor|Select-Object -First 1; $m=Get-CimInstance Win32_ComputerSystem; Write-Output $c.Name; Write-Output $m.TotalPhysicalMemory' 2>/dev/null | tr -d '\r')"
        l1="$(printf '%s\n' "$out" | sed -n '1p')"
        l2="$(printf '%s\n' "$out" | sed -n '2p')"
        [ -n "$l1" ] && cpu_name="$l1"
        case "$l2" in ''|*[!0-9]*) ;; *) ram_bytes="$l2" ;; esac
      fi
      cores="${NUMBER_OF_PROCESSORS:-0}"
      ;;
  esac
  case "$cores" in ''|*[!0-9]*) cores=0 ;; esac
  local parts=""
  [ -n "$gpu_name" ] && parts="${parts}\"gpuName\": \"$(json_escape "$gpu_name")\", "
  [ "$vram_bytes" -gt 0 ] && parts="${parts}\"vramBytes\": $vram_bytes, "
  [ -n "$cpu_name" ] && parts="${parts}\"cpuName\": \"$(json_escape "$cpu_name")\", "
  [ "$ram_bytes" -gt 0 ] && parts="${parts}\"ramBytes\": $ram_bytes, "
  [ "$cores" -gt 0 ] && parts="${parts}\"cores\": $cores, "
  parts="${parts%, }"
  [ -n "$parts" ] && printf 'specs: {%s}' "$parts"
  return 0
}
SPEC_JS="$(detect_runtime_specs)"
mkdir -p "$SUITE_DIR/.webui"
if [ -n "$SPEC_JS" ]; then
  printf 'window.__EXLLAMA_RUNTIME__ = { apiBaseUrl: "http://%s:%s", %s };\n' "$API_HOST" "$API_PORT" "$SPEC_JS" > "$SUITE_DIR/.webui/runtime-config.js"
else
  printf 'window.__EXLLAMA_RUNTIME__ = { apiBaseUrl: "http://%s:%s" };\n' "$API_HOST" "$API_PORT" > "$SUITE_DIR/.webui/runtime-config.js"
fi
if [ "$METHOD" != docker-all ] && [ -d "$SCRIPT_DIR/dist" ]; then
  cp "$SUITE_DIR/.webui/runtime-config.js" "$SCRIPT_DIR/dist/runtime-config.js" 2>/dev/null || true
fi
# Vite copies public/ into dist/ on every build, which would clobber the specs
# above with the placeholder — persist them into public/ as the source copy.
cp "$SUITE_DIR/.webui/runtime-config.js" "$SCRIPT_DIR/public/runtime-config.js" 2>/dev/null || true

# ---- Prerequisite provisioning ----
node_major() { node --version 2>/dev/null | sed -n 's/^v\([0-9]*\).*/\1/p'; }
have_node20() { command -v node >/dev/null 2>&1 && [ "$(node_major)" -ge 20 ] 2>/dev/null; }
have_git() { command -v git >/dev/null 2>&1; }
have_py312() {
  case "$OS" in
    windows) py -3.12 --version >/dev/null 2>&1 ;;
    *) command -v python3.12 >/dev/null 2>&1 ;;
  esac
}
have_docker() { command -v docker >/dev/null 2>&1 && docker info >/dev/null 2>&1; }

install_node_tarball() { # linux official tarball -> ~/.local/node
  local arch tarball url
  case "$(uname -m)" in x86_64|amd64) arch=x64 ;; arm64|aarch64) arch=arm64 ;; *) die "Unsupported arch for Node tarball: $(uname -m)" ;; esac
  tarball="node-v20.19.5-linux-$arch.tar.xz"
  url="https://nodejs.org/dist/v20.19.5/$tarball"
  mkdir -p "$HOME/.local"
  log "Downloading Node.js 20 from $url"
  curl -fsSL "$url" -o "$HOME/.local/$tarball" || die "Node.js download failed: $url"
  rm -rf "$HOME/.local/node"
  tar -xJf "$HOME/.local/$tarball" -C "$HOME/.local"
  mv "$HOME/.local/node-v20.19.5-linux-$arch" "$HOME/.local/node"
  export PATH="$HOME/.local/node/bin:$PATH"
}

ensure_git() {
  have_git && return 0
  ask_yn_install "Git" || die "Git is required but not installed and installation was declined."
  case "$OS" in
    windows) powershell.exe -NoProfile -Command "winget install --id Git.Git -e --silent" || die "Git install via winget failed; install from https://git-scm.com/download/win" ;;
    linux)
      if command -v apt-get >/dev/null; then sudo apt-get update -qq && sudo apt-get install -y git || die "apt-get install git failed"
      elif command -v dnf >/dev/null; then sudo dnf install -y git || die "dnf install git failed"
      else die "Install Git with your package manager (apt-get/dnf install git)"; fi ;;
  esac
  refresh_windows_path; hash -r 2>/dev/null || true
  have_git || die "Git still not found after install attempt."
}

ensure_node() {
  refresh_windows_path
  have_node20 && { log "Node $(node --version) found"; return 0; }
  ask_yn_install "Node.js >=20" || die "Node.js >=20 is required but not installed and installation was declined."
  case "$OS" in
    windows)
      if command -v winget.exe >/dev/null 2>&1 || command -v winget >/dev/null 2>&1; then
        powershell.exe -NoProfile -Command "winget install --id OpenJS.NodeJS.LTS -e --silent" || die "Node install via winget failed; install LTS from https://nodejs.org/"
      else die "winget not found; install Node.js LTS from https://nodejs.org/ and re-run"; fi ;;
    linux) install_node_tarball ;;
  esac
  refresh_windows_path; hash -r 2>/dev/null || true
  have_node20 || die "Node.js >=20 still not available after install (open a new terminal and re-run)."
  log "Node $(node --version) ready"
}

ensure_python312() {
  have_py312 && return 0
  # uv can provide/create 3.12 venvs; only require a system 3.12 when uv absent.
  command -v uv >/dev/null 2>&1 && { log "Python 3.12 not on PATH but uv is present (uv will provision it)"; return 0; }
  ask_yn_install "Python 3.12" || die "Python 3.12 is required for native installs and was declined/not installed."
  case "$OS" in
    windows) powershell.exe -NoProfile -Command "winget install --id Python.Python.3.12 -e --silent" || die "Python 3.12 install failed; get it from https://www.python.org/downloads/release/python-312*" ;;
    linux) die "Install Python 3.12 with your distro (or install uv: https://docs.astral.sh/uv/) then re-run" ;;
  esac
  have_py312 || die "Python 3.12 still not found after install attempt."
}

ensure_docker() {
  if have_docker; then log "Docker ready"; return 0; fi
  if command -v docker >/dev/null 2>&1; then
    log "Docker CLI present but daemon not responding; waiting up to 120s..."
  else
    ask_yn_install "Docker" || die "Docker method chosen but Docker is not installed and installation was declined. Aborting (config.toml and rendered TabbyAPI files were already written; re-run after installing Docker)."
    case "$OS" in
      windows) powershell.exe -NoProfile -Command "winget install --id Docker.DockerDesktop -e --silent" || die "Docker Desktop install failed; install from https://www.docker.com/products/docker-desktop/" ;;
      linux)
        if command -v sudo >/dev/null; then curl -fsSL https://get.docker.com | sudo sh || die "Docker install script failed; see https://docs.docker.com/engine/install/"
        else die "Install Docker: https://docs.docker.com/engine/install/ then re-run"; fi ;;
    esac
  fi
  local waited=0
  while ! have_docker; do
    [ "$waited" -ge 120 ] && break
    sleep 10; waited=$((waited + 10))
    log "Waiting for Docker daemon... (${waited}s)"
  done
  if ! have_docker; then
    case "$OS" in
      windows) die "Docker installed/found but daemon is down. Start Docker Desktop and re-run ./install.sh" ;;
      linux) die "Docker daemon is down. Start it with: sudo systemctl start docker, then re-run ./install.sh" ;;
    esac
  fi
}

check_compose_version() { # !override needs Compose >= 2.24.4
  command -v docker >/dev/null 2>&1 || return 0
  local ver major minor patch rest
  ver="$(docker compose version --short 2>/dev/null || true)"
  [ -n "$ver" ] || return 0
  ver="${ver#v}"
  major="${ver%%.*}"; rest="${ver#*.}"
  minor="${rest%%.*}"; patch="${rest#*.}"; patch="${patch%%.*}"
  case "$major" in ''|*[!0-9]*) return 0 ;; esac
  case "$minor" in ''|*[!0-9]*) return 0 ;; esac
  case "$patch" in *[!0-9]*) patch="$(printf '%s' "$patch" | sed 's/[^0-9].*//')" ;; esac
  [ -n "$patch" ] || patch=0
  if [ "$major" -gt 2 ] || { [ "$major" -eq 2 ] && { [ "$minor" -gt 24 ] || { [ "$minor" -eq 24 ] && [ "$patch" -ge 4 ]; }; }; }; then
    return 0
  fi
  die "Docker Compose ≥ 2.24.4 required (Docker Desktop 4.27+); run: docker compose version"
}

# ---- Render tabbyAPI/config.yml + api_tokens.yml from config.toml ----
BACKEND_DIR="$SUITE_DIR/tabbyAPI"
ADMIN_KEY=""
# Files rewritten this run; on a failed render they are restored from their .bak.
BACKUPS=()

backup_file() { # $1 file: keep a .bak of the current contents before regenerating
  local f="$1"
  [ -f "$f" ] || return 0
  cp -p "$f" "$f.bak" || die "Could not back up $f"
  BACKUPS+=("$f")
  log "Backed up $f to $f.bak (restore: cp \"$f.bak\" \"$f\")"
}

restore_backups() {
  local f
  for f in ${BACKUPS[@]+"${BACKUPS[@]}"}; do
    [ -f "$f.bak" ] && cp -p "$f.bak" "$f" && log "Restored $f from $f.bak"
  done
}

render_config_yml() {
  local cfg="$BACKEND_DIR/config.yml" origins tmp tmpseen tmp2
  origins="[\"http://localhost:$WEBUI_PORT\", \"http://127.0.0.1:$WEBUI_PORT\""
  case "$HOST_CFG" in 127.0.0.1|0.0.0.0|localhost) ;; *) origins="$origins, \"http://$HOST_CFG:$WEBUI_PORT\"" ;; esac
  origins="$origins]"
  if [ ! -f "$cfg" ]; then
    printf 'network:\n  host: %s\n  port: %s\n  allowed_origins: %s\n' "$HOST_CFG" "$API_PORT" "$origins" > "$cfg"
    log "Wrote $cfg (host $HOST_CFG, port $API_PORT)"
    return 0
  fi
  tmp="$cfg.tmp"; tmpseen="$cfg.seen"; tmp2="$cfg.tmp2"
  : > "$tmpseen"
  awk -v host="$HOST_CFG" -v port="$API_PORT" -v origins="$origins" -v seen="$tmpseen" '
    { sub(/\r$/, "") }
    /^network:[[:space:]]*(#.*)?$/ { innet=1; skip=0; print "network" > seen; print; next }
    /^[^[:space:]#]/ { innet=0; skip=0 }
    innet && /^  [A-Za-z_][A-Za-z0-9_]*:/ { skip=0 }
    innet && skip && /^[[:space:]]+[^[:space:]#]/ { next }
    innet && /^  host:/ { print "  host: " host; print "host" > seen; next }
    innet && /^  port:/ { print "  port: " port; print "port" > seen; next }
    innet && /^  allowed_origins:/ { print "  allowed_origins: " origins; print "allowed_origins" > seen; skip=1; next }
    { print }' "$cfg" > "$tmp"
  awk -v seen="$tmpseen" -v host="$HOST_CFG" -v port="$API_PORT" -v origins="$origins" '
    BEGIN { while ((getline l < seen) > 0) have[l]=1 }
    /^network:[[:space:]]*(#.*)?$/ {
      print
      if (!have["host"]) print "  host: " host
      if (!have["port"]) print "  port: " port
      if (!have["allowed_origins"]) print "  allowed_origins: " origins
      next }
    { print }
    END { if (!have["network"]) { print "network:"; print "  host: " host; print "  port: " port; print "  allowed_origins: " origins } }' "$tmp" > "$tmp2"
  if cmp -s "$tmp2" "$cfg"; then
    # Unchanged: leave the file (and any older .bak) untouched.
    rm -f "$tmp" "$tmpseen" "$tmp2"
    log "$cfg already matches config.toml"
    return 0
  fi
  backup_file "$cfg"
  mv "$tmp2" "$cfg"
  rm -f "$tmp" "$tmpseen"
  log "Updated $cfg network host/port/allowed_origins from config.toml"
}

gen_random_key() {
  local k="" pybin
  if [ -r /dev/urandom ]; then k="$(od -An -N16 -tx1 /dev/urandom 2>/dev/null | tr -d ' \n')"; fi
  if [ -z "$k" ] && command -v openssl >/dev/null 2>&1; then k="$(openssl rand -hex 16 2>/dev/null || true)"; fi
  if [ -z "$k" ]; then
    for pybin in python3 python py; do
      command -v "$pybin" >/dev/null 2>&1 || continue
      k="$("$pybin" -c 'import secrets; print(secrets.token_hex(16))' 2>/dev/null || true)"
      [ -n "$k" ] && break
    done
  fi
  [ -n "$k" ] || die "Could not generate a random key (no /dev/urandom, openssl, or python available)"
  printf '%s' "$k"
}

existing_token() { # $1 file $2 key -> existing value (quotes stripped) or ""
  [ -f "$1" ] || return 0
  sed -n "s/^[[:space:]]*$2[[:space:]]*:[[:space:]]*//p" "$1" | head -1 | tr -d '\r' | sed 's/^["'\'']//; s/["'\'']$//' || true
}

render_api_tokens() {
  local file="$BACKEND_DIR/api_tokens.yml"
  local eff_api eff_admin src_api src_admin from_toml=0
  if [ -n "$CFG_API_KEY" ]; then eff_api="$CFG_API_KEY"; src_api="from config.toml"; from_toml=1
  elif eff_api="$(existing_token "$file" api_key)" && [ -n "$eff_api" ]; then src_api="kept from api_tokens.yml"
  else eff_api="$(gen_random_key)"; src_api="generated (saved to tabbyAPI/api_tokens.yml)"; fi
  if [ -n "$CFG_ADMIN_KEY" ]; then eff_admin="$CFG_ADMIN_KEY"; src_admin="from config.toml"; from_toml=1
  elif eff_admin="$(existing_token "$file" admin_key)" && [ -n "$eff_admin" ]; then src_admin="kept from api_tokens.yml"
  else eff_admin="$(gen_random_key)"; src_admin="generated (saved to tabbyAPI/api_tokens.yml)"; fi
  ADMIN_KEY="$eff_admin"
  if [ ! -f "$file" ] || [ "$from_toml" -eq 1 ]; then
    backup_file "$file"
    { printf 'api_key: %s\n' "$eff_api"; printf 'admin_key: %s\n' "$eff_admin"; } > "$file.tmp"
    mv "$file.tmp" "$file"
    [ "$src_api" = "generated (saved to tabbyAPI/api_tokens.yml)" ] || [ "$src_admin" = "generated (saved to tabbyAPI/api_tokens.yml)" ] && log "api_tokens.yml: generated key(s) (saved to tabbyAPI/api_tokens.yml)"
  fi
  log "api_tokens.yml: api_key $src_api"
  log "api_tokens.yml: admin_key $src_admin"
}

write_docker_override() {
  local override="$BACKEND_DIR/docker-compose.override.yml" service dockerfile
  if [ "$GPU_LIB" = rocm ]; then service=tabbyapi-rocm; dockerfile="./docker/Dockerfile.rocm"; else service=tabbyapi; dockerfile="./docker/Dockerfile.cu13"; fi
  {
    printf 'services:\n  %s:\n' "$service"
    printf '    ports: !override\n      - "%s:%s:5000"\n' "$HOST_CFG" "$API_PORT"
    printf '    volumes: !override\n      - ../config.yml:/app/config.yml\n      - ../api_tokens.yml:/app/api_tokens.yml\n      - ../models:/app/models\n'
    if [ "$DOCKER_SOURCE" = pinned ]; then
      printf '    build:\n      context: ..\n      dockerfile: %s\n' "$dockerfile"
      if [ "$GPU_LIB" = rocm ]; then printf '      args:\n        ROCM_TARGETS: "%s"\n' "$ROCM_TARGETS"; fi
    fi
    if [ "$METHOD" = docker-all ]; then
      printf '  webui:\n'
      printf '    build:\n      context: ../../ExllamaWebui\n      dockerfile: docker/Dockerfile\n'
      printf '    ports:\n      - "%s:%s:80"\n' "$HOST_CFG" "$WEBUI_PORT"
      printf '    volumes:\n      - ../../.webui/runtime-config.js:/usr/share/nginx/html/runtime-config.js:ro\n'
      printf '    depends_on:\n      - %s\n' "$service"
    fi
  } > "$override"
  log "Wrote $override (service $service, source $DOCKER_SOURCE)"
}

compose_up() { # compose_up [build] — from tabbyAPI/docker, profile for rocm
  check_compose_version
  local extra=()
  [ "${1:-}" = build ] && extra=(--build)
  if [ "$GPU_LIB" = rocm ]; then
    (cd "$BACKEND_DIR/docker" && docker compose -f docker-compose.yml -f ../docker-compose.override.yml --profile rocm up -d "${extra[@]}") || die "docker compose up failed; see 'docker compose logs' in tabbyAPI/docker (needs Compose ≥ 2.24.4)"
  else
    (cd "$BACKEND_DIR/docker" && docker compose -f docker-compose.yml -f ../docker-compose.override.yml up -d "${extra[@]}") || die "docker compose up failed; see 'docker compose logs' in tabbyAPI/docker (needs Compose ≥ 2.24.4)"
  fi
}

# ---- Install ----
if [ "$LAUNCH_ONLY" -eq 0 ]; then
  ensure_git
  if [ "$METHOD" = native ] || [ "$METHOD" = docker ]; then ensure_node; fi
  if [ "$METHOD" = native ]; then ensure_python312; fi

  # ---- Backend sync to pinned commit ----
  if [ ! -d "$BACKEND_DIR/.git" ]; then
    log "Cloning TabbyAPI into $BACKEND_DIR"
    git clone "$BACKEND_REPO" "$BACKEND_DIR" || die "git clone of TabbyAPI failed"
  fi
  git -C "$BACKEND_DIR" fetch origin || die "git fetch in tabbyAPI failed"
  if ! git -C "$BACKEND_DIR" checkout "$PINNED_COMMIT"; then
    die "Could not check out pinned TabbyAPI commit $PINNED_COMMIT. Commit/stash/remove local changes in tabbyAPI and re-run."
  fi
  HEAD_SHA="$(git -C "$BACKEND_DIR" rev-parse HEAD)"
  [ "$HEAD_SHA" = "$PINNED_COMMIT" ] || die "Backend HEAD $HEAD_SHA != pinned $PINNED_COMMIT"
  log "TabbyAPI checked out at pinned commit"

  # ---- Dashboard-required TabbyAPI endpoints (api-key generation, network access) ----
  PATCH_FILE="$SCRIPT_DIR/patches/tabbyapi-dashboard-endpoints.patch"
  if [ -f "$PATCH_FILE" ]; then
    if git -C "$BACKEND_DIR" apply --check "$PATCH_FILE" 2>/dev/null; then
      git -C "$BACKEND_DIR" apply "$PATCH_FILE" || die "Applying $PATCH_FILE to TabbyAPI failed"
      log "Applied dashboard endpoints patch to TabbyAPI"
    elif git -C "$BACKEND_DIR" apply --reverse --check "$PATCH_FILE" 2>/dev/null; then
      log "TabbyAPI dashboard endpoints patch already applied"
    else
      die "TabbyAPI dashboard endpoints patch does not apply cleanly (upstream drift?). Reconcile $PATCH_FILE against pinned TabbyAPI $PINNED_COMMIT."
    fi
  fi
fi

# ---- Render backend files (install and --launch-only) ----
if [ ! -d "$BACKEND_DIR" ]; then
  if [ "$LAUNCH" -eq 1 ]; then die "tabbyAPI/ not found in suite dir $SUITE_DIR (run without --launch-only first)"; fi
else
  # Both renders must succeed: otherwise restore the previous config (no half-updated files).
  set +e
  render_config_yml && render_api_tokens
  RENDER_RC=$?
  set -e
  if [ "$RENDER_RC" -ne 0 ]; then
    restore_backups
    die "Updating TabbyAPI configuration failed; previous files were restored from *.bak"
  fi
  if [ "$METHOD" != native ]; then write_docker_override; fi
fi

# Docker prerequisite runs after the override is written (so it exists even when Docker is missing).
if [ "$LAUNCH_ONLY" -eq 0 ] && [ "$METHOD" != native ]; then
  ensure_docker
fi

if [ "$LAUNCH_ONLY" -eq 0 ]; then
  # ---- Method branch ----
  if [ "$METHOD" = native ]; then
    VENV_PY=""
    if [ "$OS" = windows ]; then VENV_PY="$BACKEND_DIR/venv/Scripts/python.exe"; else VENV_PY="$BACKEND_DIR/venv/bin/python"; fi
    if [ -x "$VENV_PY" ]; then
      log "Existing venv found at $BACKEND_DIR/venv (reusing)"
    elif command -v uv >/dev/null 2>&1; then
      (cd "$BACKEND_DIR" && uv venv venv -p 3.12) || die "uv venv creation failed"
    else
      case "$OS" in
        windows) (cd "$BACKEND_DIR" && py -3.12 -m venv venv) || die "venv creation failed (py -3.12)" ;;
        *) (cd "$BACKEND_DIR" && python3.12 -m venv venv) || die "venv creation failed (python3.12)" ;;
      esac
    fi
    [ -x "$VENV_PY" ] || die "venv python not created at $VENV_PY"
    # start.py shells out to `uv pip install` without a target: point uv at the venv.
    if [ "$OS" = windows ]; then
      VENV_WIN="$(cygpath -w "$BACKEND_DIR/venv" 2>/dev/null || printf '%s' "$BACKEND_DIR/venv")"
      VENV_PY_WIN="$(cygpath -w "$VENV_PY" 2>/dev/null || printf '%s' "$VENV_PY")"
    else
      VENV_WIN="$BACKEND_DIR/venv"; VENV_PY_WIN="$VENV_PY"
    fi
    log "Installing TabbyAPI dependencies (gpu-lib $GPU_LIB): this can take a while on first run"
    if [ "$GPU_LIB" = rocm ] && [ -n "$ROCM_TARGETS" ]; then
      (cd "$BACKEND_DIR" && VIRTUAL_ENV="$VENV_WIN" UV_PYTHON="$VENV_PY_WIN" "$VENV_PY" start.py --gpu-lib "$GPU_LIB" --rocm-targets "$ROCM_TARGETS" --update-deps) || die "start.py --update-deps failed"
    else
      (cd "$BACKEND_DIR" && VIRTUAL_ENV="$VENV_WIN" UV_PYTHON="$VENV_PY_WIN" "$VENV_PY" start.py --gpu-lib "$GPU_LIB" --update-deps) || die "start.py --update-deps failed"
    fi
  else
    if [ "$DOCKER_SOURCE" = pinned ]; then compose_up build; else compose_up; fi
    LIMIT=300; [ "$DOCKER_SOURCE" = pinned ] && LIMIT=1800
    wait_health "$API_PORT" "$LIMIT" || die "Backend did not become healthy on port $API_PORT within ${LIMIT}s. Check $SUITE_DIR/logs and 'docker compose logs' in tabbyAPI/docker."
  fi

  # ---- WebUI deps + build (host methods only; docker-all builds in its image) ----
  if [ "$METHOD" != docker-all ]; then
    refresh_windows_path
    log "Installing WebUI dependencies and building"
    (cd "$SCRIPT_DIR" && npm ci --no-audit --no-fund) || die "npm ci failed in ExllamaWebui (package-lock.json out of sync? run npm install locally and commit the lockfile)"
    (cd "$SCRIPT_DIR" && npm run build) || die "npm run build failed in ExllamaWebui"
    [ -d "$SCRIPT_DIR/dist" ] || die "WebUI dist/ missing after build"
    cp "$SUITE_DIR/.webui/runtime-config.js" "$SCRIPT_DIR/dist/runtime-config.js" || die "Could not copy runtime-config.js into dist/"
  fi
fi

# ---- Launch ----
if [ "$LAUNCH" -eq 1 ]; then
  [ -d "$BACKEND_DIR" ] || die "tabbyAPI/ not found in suite dir $SUITE_DIR (run without --launch-only first)"
  if [ "$METHOD" != native ]; then
    compose_up
  else
    if [ "$OS" = windows ]; then VENV_PY="$BACKEND_DIR/venv/Scripts/python.exe"; else VENV_PY="$BACKEND_DIR/venv/bin/python"; fi
    [ -x "$VENV_PY" ] || die "venv python missing at $VENV_PY (run install first)"
    if curl -fsS "http://127.0.0.1:$API_PORT/health" >/dev/null 2>&1; then
      log "Backend already healthy on port $API_PORT"
    else
      log "Starting TabbyAPI backend (log: $SUITE_DIR/logs/tabbyapi.log)"
      (cd "$BACKEND_DIR" && nohup "$VENV_PY" main.py > "$SUITE_DIR/logs/tabbyapi.log" 2>&1 &)
    fi
  fi
  wait_health "$API_PORT" 180 || die "Backend did not become healthy on port $API_PORT within 180s. See $SUITE_DIR/logs/tabbyapi.log"
  log "Backend healthy at http://$API_HOST:$API_PORT"

  if [ "$METHOD" != docker-all ]; then
    refresh_windows_path
    # Refresh the served runtime config (covers --launch-only port changes).
    if [ -d "$SCRIPT_DIR/dist" ]; then cp "$SUITE_DIR/.webui/runtime-config.js" "$SCRIPT_DIR/dist/runtime-config.js" 2>/dev/null || true; fi
    if curl -fsS "http://127.0.0.1:$WEBUI_PORT/" >/dev/null 2>&1; then
      log "Dashboard already answering on port $WEBUI_PORT"
    else
      log "Starting WebUI preview on http://localhost:$WEBUI_PORT (log: $SUITE_DIR/logs/exllamawebui.log)"
      (cd "$SCRIPT_DIR" && nohup npm run preview -- --port "$WEBUI_PORT" --host "$HOST_CFG" > "$SUITE_DIR/logs/exllamawebui.log" 2>&1 &)
    fi
    wait_webui "$WEBUI_PORT" 60 || die "Dashboard did not answer on port $WEBUI_PORT within 60s. See $SUITE_DIR/logs/exllamawebui.log"
  else
    wait_webui "$WEBUI_PORT" 60 || die "Dashboard did not answer on port $WEBUI_PORT within 60s. Check 'docker compose logs webui' in tabbyAPI/docker."
  fi

  log "Dashboard: http://localhost:$WEBUI_PORT"
  log "API base URL (for SillyTavern etc.): http://$API_HOST:$API_PORT/v1"
  log "Relaunch later: cd $SUITE_DIR && ./start.sh"
  OPEN_URL="http://localhost:$WEBUI_PORT/"
  if [ -n "$ADMIN_KEY" ]; then
    ENC_KEY="$(printf '%s' "$ADMIN_KEY" | sed 's/%/%25/g; s/&/%26/g; s/#/%23/g; s/ /%20/g')"
    OPEN_URL="http://localhost:$WEBUI_PORT/#key=$ENC_KEY"
  fi
  case "$OS" in
    windows) start "" "$OPEN_URL" >/dev/null 2>&1 || log "Browser open failed; use the Dashboard URL above." ;;
    linux) xdg-open "$OPEN_URL" >/dev/null 2>&1 || log "Browser open failed; use the Dashboard URL above." ;;
  esac
else
  log "Install complete. Relaunch later: cd $SUITE_DIR && ./start.sh"
fi
