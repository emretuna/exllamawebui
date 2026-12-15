#!/usr/bin/env bash
# ExllamaWebui installer/launcher — the sole installer. Safe to re-run.
# Windows: run inside Git Bash (PowerShell/cmd unsupported).
set -euo pipefail

LOG_PREFIX="[ExllamaWebui]"
log() { printf '%s %s\n' "$LOG_PREFIX" "$*"; }
die() { printf '%s ERROR: %s\n' "$LOG_PREFIX" "$*" >&2; exit 1; }

usage() {
  cat <<'EOF'
Usage: ./install.sh [options]

  --method native|docker     Install method (default: remembered or native)
  --gpu-lib cu12|cu13|rocm   GPU library for native installs
  --rocm-targets "<gfx...>"  ROCm gfx targets (required for Docker ROCm)
  --backend-port N           TabbyAPI backend port (1024-65535, default 5000)
  --docker-source pinned|published
                             Docker image: build pinned source or published ghcr.io image
  --install-dir DIR          Suite dir (default: parent of this ExllamaWebui clone)
  --yes                      Accept all defaults, install prerequisites without asking
  --no-launch                Install/build only, do not launch or open browser
  --launch-only              Only launch backend + WebUI (uses saved choices)
  --reconfigure              Re-ask questions instead of remembered choices
  -h, --help                 Show this help
EOF
}

# ---- OS detection ----
if [ -n "${MSYSTEM:-}" ]; then
  OS=windows
else
case "$(uname -s)" in
  MINGW*|MSYS*|CYGWIN*|Windows_NT*) OS=windows ;;
  Darwin) OS=macos ;;
  Linux) OS=linux ;;
  *) die "Unsupported OS: $(uname -s)" ;;
esac
fi

# ---- Suite / script dirs ----
SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SUITE_DIR="$(dirname "$SCRIPT_DIR")"
ENV_FILE=""

# ---- Flags ----
METHOD=""; GPU_LIB=""; ROCM_TARGETS=""; BACKEND_PORT=""; DOCKER_SOURCE=""
ASSUME_YES=0; LAUNCH=1; LAUNCH_ONLY=0; RECONFIGURE=0; INSTALL_DIR=""
while [ $# -gt 0 ]; do
  case "$1" in
    --method) [ $# -ge 2 ] || { usage >&2; exit 2; }; METHOD="$2"; shift 2 ;;
    --method=*) METHOD="${1#*=}"; shift ;;
    --gpu-lib) [ $# -ge 2 ] || { usage >&2; exit 2; }; GPU_LIB="$2"; shift 2 ;;
    --gpu-lib=*) GPU_LIB="${1#*=}"; shift ;;
    --rocm-targets) [ $# -ge 2 ] || { usage >&2; exit 2; }; ROCM_TARGETS="$2"; shift 2 ;;
    --rocm-targets=*) ROCM_TARGETS="${1#*=}"; shift ;;
    --backend-port) [ $# -ge 2 ] || { usage >&2; exit 2; }; BACKEND_PORT="$2"; shift 2 ;;
    --backend-port=*) BACKEND_PORT="${1#*=}"; shift ;;
    --docker-source) [ $# -ge 2 ] || { usage >&2; exit 2; }; DOCKER_SOURCE="$2"; shift 2 ;;
    --docker-source=*) DOCKER_SOURCE="${1#*=}"; shift ;;
    --install-dir) [ $# -ge 2 ] || { usage >&2; exit 2; }; INSTALL_DIR="$2"; shift 2 ;;
    --install-dir=*) INSTALL_DIR="${1#*=}"; shift ;;
    --yes) ASSUME_YES=1; shift ;;
    --no-launch) LAUNCH=0; shift ;;
    --launch-only) LAUNCH_ONLY=1; shift ;;
    --reconfigure) RECONFIGURE=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) echo "Unknown flag: $1" >&2; usage >&2; exit 2 ;;
  esac
done

[ -n "$INSTALL_DIR" ] && SUITE_DIR="$INSTALL_DIR"
mkdir -p "$SUITE_DIR/logs"
ENV_FILE="$SUITE_DIR/.exllamawebui-install.env"

# Remembered choices (saved values never override explicit flags).
S_METHOD=""; S_GPU=""; S_ROCM=""; S_PORT=""; S_DOCKER_SRC=""
if [ -f "$ENV_FILE" ] && [ "$RECONFIGURE" -eq 0 ]; then
  # shellcheck disable=SC1090
  . "$ENV_FILE" || true
  S_METHOD="${INSTALL_METHOD:-}"; S_GPU="${GPU_LIB_SAVED:-}"; S_ROCM="${ROCM_TARGETS_SAVED:-}"
  S_PORT="${BACKEND_PORT_SAVED:-}"; S_DOCKER_SRC="${DOCKER_SOURCE_SAVED:-}"
fi
[ -z "$METHOD" ] && METHOD="$S_METHOD"
[ -z "$GPU_LIB" ] && GPU_LIB="$S_GPU"
[ -z "$ROCM_TARGETS" ] && ROCM_TARGETS="$S_ROCM"
[ -z "$BACKEND_PORT" ] && BACKEND_PORT="$S_PORT"
[ -z "$DOCKER_SOURCE" ] && DOCKER_SOURCE="$S_DOCKER_SRC"

is_tty() { [ -t 0 ]; }

ask_choice() { # ask_choice "prompt" "default" -> stdout answer
  local prompt="$1" def="$2" ans=""
  if is_tty && [ "$ASSUME_YES" -eq 0 ]; then
    read -r -p "$LOG_PREFIX $prompt [$def] " ans || ans=""
    [ -z "$ans" ] && ans="$def"
  else
    ans="$def"
  fi
  printf '%s' "$ans"
}

ask_yn_install() { # ask_yn_install "X" -> 0 install, 1 skip  (--yes installs; pipe input honoured)
  local what="$1" ans=""
  if [ "$ASSUME_YES" -eq 1 ]; then return 0; fi
  read -r -p "$LOG_PREFIX Install $what now? [Y/n] " ans || ans=""
  case "$ans" in n|N|no|NO) return 1 ;; *) return 0 ;; esac
}

save_env() {
  {
    printf 'INSTALL_METHOD=%s\n' "$METHOD"
    printf 'GPU_LIB_SAVED=%s\n' "$GPU_LIB"
    printf 'ROCM_TARGETS_SAVED=%s\n' "$ROCM_TARGETS"
    printf 'BACKEND_PORT_SAVED=%s\n' "$BACKEND_PORT"
    printf 'DOCKER_SOURCE_SAVED=%s\n' "$DOCKER_SOURCE"
  } > "$ENV_FILE"
  log "Saved choices to $ENV_FILE"
}

valid_port() { case "$1" in ''|*[!0-9]*) return 1 ;; esac; [ "$1" -ge 1024 ] && [ "$1" -le 65535 ]; }
valid_rocm() { [[ "$1" =~ ^gfx[0-9a-f]{3,4}(,\ ?gfx[0-9a-f]{3,4})*$ ]]; }

# ---- compat.json (pinned backend) ----
COMPAT="$SCRIPT_DIR/compat.json"
[ -f "$COMPAT" ] || die "compat.json not found next to install.sh ($COMPAT)"
PINNED_COMMIT="$(sed -n 's/.*"commit"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$COMPAT" | head -1)"
BACKEND_REPO="$(sed -n 's/.*"repository"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "$COMPAT" | head -1)"
[ -n "$PINNED_COMMIT" ] && [ -n "$BACKEND_REPO" ] || die "compat.json missing tabbyapi.commit/repository"
log "Pinned TabbyAPI commit: $PINNED_COMMIT"

if [ "$LAUNCH_ONLY" -eq 0 ]; then
  # ---- Prompt sequence (flags/env win; tty-only config prompts) ----
  if [ -z "$METHOD" ]; then
    if is_tty && [ "$ASSUME_YES" -eq 0 ]; then
      echo "$LOG_PREFIX Install method: [1] Native (Python venv)  [2] Docker"
      m="$(ask_choice 'Method (1/2)' '1')"
      case "$m" in 2|docker|Docker) METHOD=docker ;; *) METHOD=native ;; esac
    else METHOD=native; fi
  fi
  case "$METHOD" in native|docker) ;; *) die "Invalid --method: $METHOD (expected native|docker)" ;; esac

  if [ "$METHOD" = native ] && [ -z "$GPU_LIB" ]; then
    if command -v nvidia-smi >/dev/null 2>&1; then def_gpu=cu12; else def_gpu=cu12; fi
    GPU_LIB="$(ask_choice 'GPU library (cu12|cu13|rocm)' "$def_gpu")"
  fi
  case "${GPU_LIB:-cu12}" in cu12|cu13|rocm|"") GPU_LIB="${GPU_LIB:-cu12}" ;; *) die "Invalid --gpu-lib: $GPU_LIB" ;; esac

  if [ "$METHOD" = docker ] && [ -z "$DOCKER_SOURCE" ]; then
    if is_tty && [ "$ASSUME_YES" -eq 0 ]; then
      echo "$LOG_PREFIX Docker image source: [1] Build from pinned source (exact compat, slow)  [2] Published ghcr.io image (fast, may drift)"
      d="$(ask_choice 'Image source (1/2)' '1')"
      case "$d" in 2|published) DOCKER_SOURCE=published ;; *) DOCKER_SOURCE=pinned ;; esac
    else DOCKER_SOURCE=pinned; fi
  fi
  case "${DOCKER_SOURCE:-pinned}" in pinned|published) DOCKER_SOURCE="${DOCKER_SOURCE:-pinned}" ;; *) die "Invalid --docker-source: $DOCKER_SOURCE" ;; esac

  if [ "$METHOD" = docker ] && [ "$GPU_LIB" = rocm ]; then
    if [ "$OS" != linux ]; then
      log "WARNING: ROCm Docker needs Linux (/dev/kfd); this is $OS."
      if is_tty && [ "$ASSUME_YES" -eq 0 ]; then
        a="$(ask_choice 'Switch to native method? [Y/n]' 'Y')"
        case "$a" in n|N) die "ROCm Docker requires Linux; aborting." ;; esac
        METHOD=native
      else die "ROCm Docker requires Linux; aborting."; fi
    else
      while [ -z "$ROCM_TARGETS" ] || ! valid_rocm "$ROCM_TARGETS"; do
        [ -n "$ROCM_TARGETS" ] && log "Invalid ROCm targets: $ROCM_TARGETS"
        if is_tty && [ "$ASSUME_YES" -eq 0 ]; then
          ROCM_TARGETS="$(ask_choice 'ROCm gfx targets (e.g. gfx1100 or gfx1100,gfx1201)' '')"
        else die "Docker ROCm requires --rocm-targets matching gfx[0-9a-f]{3,4}"; fi
      done
    fi
  fi

  while ! valid_port "${BACKEND_PORT:-}"; do
    if [ -n "${BACKEND_PORT:-}" ]; then log "Invalid backend port: $BACKEND_PORT (need integer 1024-65535)"; BACKEND_PORT=""; fi
    BACKEND_PORT="$(ask_choice 'Backend port' '5000')"
    valid_port "$BACKEND_PORT" || BACKEND_PORT=""
    is_tty || [ -n "$BACKEND_PORT" ] || BACKEND_PORT=5000
  done

  if is_tty && [ "$ASSUME_YES" -eq 0 ] && [ "$LAUNCH" -eq 1 ]; then
    a="$(ask_choice 'Launch and open WebUI when done? [Y/n]' 'Y')"
    case "$a" in n|N) LAUNCH=0 ;; esac
  fi
  save_env
fi
METHOD="${METHOD:-native}"; GPU_LIB="${GPU_LIB:-cu12}"; DOCKER_SOURCE="${DOCKER_SOURCE:-pinned}"; BACKEND_PORT="${BACKEND_PORT:-5000}"
valid_port "$BACKEND_PORT" || die "Invalid backend port: $BACKEND_PORT"

wait_health() { # wait_health port seconds -> 0 healthy
  local port="$1" limit="$2" waited=0
  while [ "$waited" -le "$limit" ]; do
    if curl -fsS "http://127.0.0.1:$port/health" >/dev/null 2>&1; then return 0; fi
    [ "$waited" -ge "$limit" ] && break
    sleep 5; waited=$((waited + 5))
  done
  return 1
}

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

refresh_windows_path() {
  [ "$OS" = windows ] || return 0
  export PATH="/c/Program Files/nodejs:/c/Program Files/Git/cmd:$PATH"
  hash -r 2>/dev/null || true
}

install_node_tarball() { # linux/macos official tarball -> ~/.local/node
  local arch tarball url
  case "$(uname -m)" in x86_64|amd64) arch=x64 ;; arm64|aarch64) arch=arm64 ;; *) die "Unsupported arch for Node tarball: $(uname -m)" ;; esac
  tarball="node-v20.19.5-$([ "$OS" = macos ] && echo darwin || echo linux)-$arch.tar.xz"
  url="https://nodejs.org/dist/v20.19.5/$tarball"
  mkdir -p "$HOME/.local"
  log "Downloading Node.js 20 from $url"
  curl -fsSL "$url" -o "$HOME/.local/$tarball" || die "Node.js download failed: $url"
  rm -rf "$HOME/.local/node"
  tar -xJf "$HOME/.local/$tarball" -C "$HOME/.local"
  mv "$HOME/.local/node-v20.19.5-$([ "$OS" = macos ] && echo darwin || echo linux)-$arch" "$HOME/.local/node"
  export PATH="$HOME/.local/node/bin:$PATH"
}

ensure_git() {
  have_git && return 0
  ask_yn_install "Git" || die "Git is required but not installed and installation was declined."
  case "$OS" in
    windows) powershell.exe -NoProfile -Command "winget install --id Git.Git -e --silent" || die "Git install via winget failed; install from https://git-scm.com/download/win" ;;
    macos) command -v brew >/dev/null && brew install git || die "Install Git: xcode-select --install (or brew install git)" ;;
    linux)
      if command -v apt-get >/dev/null; then sudo apt-get update -qq && sudo apt-get install -y git || die "apt-get install git failed"
      elif command -v dnf >/dev/null; then sudo dnf install -y git || die "dnf install git failed"
      else die "Install Git with your package manager (apt-get/dnf install git)"; fi ;;
  esac
  refresh_windows_path; hash -r 2>/dev/null || true
  have_git || die "Git still not found after install attempt."
}

ensure_node() {
  have_node20 && { log "Node $(node --version) found"; return 0; }
  ask_yn_install "Node.js >=20" || die "Node.js >=20 is required but not installed and installation was declined."
  case "$OS" in
    windows)
      if command -v winget.exe >/dev/null 2>&1 || command -v winget >/dev/null 2>&1; then
        powershell.exe -NoProfile -Command "winget install --id OpenJS.NodeJS.LTS -e --silent" || die "Node install via winget failed; install LTS from https://nodejs.org/"
      else die "winget not found; install Node.js LTS from https://nodejs.org/ and re-run"; fi ;;
    macos)
      if command -v brew >/dev/null; then brew install node@20 || install_node_tarball; else install_node_tarball; fi ;;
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
    macos) command -v brew >/dev/null && brew install python@3.12 || die "Install Python 3.12: brew install python@3.12 or https://www.python.org/downloads/" ;
      command -v brew >/dev/null && brew link --overwrite python@3.12 >/dev/null 2>&1 || true ;;
    linux) die "Install Python 3.12 with your distro (or install uv: https://docs.astral.sh/uv/) then re-run" ;;
  esac
  have_py312 || die "Python 3.12 still not found after install attempt."
}

ensure_docker() {
  if have_docker; then log "Docker ready"; return 0; fi
  if command -v docker >/dev/null 2>&1; then
    log "Docker CLI present but daemon not responding; waiting up to 120s..."
  else
    ask_yn_install "Docker" || die "Docker method chosen but Docker is not installed and installation was declined. Aborting (no changes made beyond saved choices)."
    case "$OS" in
      windows) powershell.exe -NoProfile -Command "winget install --id Docker.DockerDesktop -e --silent" || die "Docker Desktop install failed; install from https://www.docker.com/products/docker-desktop/" ;;
      macos) command -v brew >/dev/null && brew install --cask docker || die "Install Docker Desktop from https://www.docker.com/products/docker-desktop/" ;;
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
      macos) die "Docker installed/found but daemon is down. Start Docker Desktop and re-run ./install.sh" ;;
      linux) die "Docker daemon is down. Start it with: sudo systemctl start docker — then re-run ./install.sh" ;;
    esac
  fi
}

if [ "$LAUNCH_ONLY" -eq 0 ]; then
  ensure_git
  ensure_node
  if [ "$METHOD" = native ]; then ensure_python312; else ensure_docker; fi

  # ---- Backend sync to pinned commit ----
  BACKEND_DIR="$SUITE_DIR/tabbyAPI"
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

  # ---- Backend config (minimal, only when absent) ----
  if [ ! -f "$BACKEND_DIR/config.yml" ]; then
    log "Writing minimal tabbyAPI/config.yml"
    if [ "$METHOD" = docker ]; then
      cat > "$BACKEND_DIR/config.yml" <<EOF
network:
  host: 127.0.0.1
  allowed_origins: ["http://localhost:5173"]
EOF
    else
      cat > "$BACKEND_DIR/config.yml" <<EOF
network:
  host: 127.0.0.1
  port: $BACKEND_PORT
  allowed_origins: ["http://localhost:5173"]
EOF
    fi
  else
    log "Existing tabbyAPI/config.yml left untouched"
  fi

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
    log "Installing TabbyAPI dependencies (gpu-lib $GPU_LIB) — this can take a while on first run"
    if [ "$GPU_LIB" = rocm ] && [ -n "$ROCM_TARGETS" ]; then
      (cd "$BACKEND_DIR" && VIRTUAL_ENV="$VENV_WIN" UV_PYTHON="$VENV_PY_WIN" "$VENV_PY" start.py --gpu-lib "$GPU_LIB" --rocm-targets "$ROCM_TARGETS" --update-deps) || die "start.py --update-deps failed"
    else
      (cd "$BACKEND_DIR" && VIRTUAL_ENV="$VENV_WIN" UV_PYTHON="$VENV_PY_WIN" "$VENV_PY" start.py --gpu-lib "$GPU_LIB" --update-deps) || die "start.py --update-deps failed"
    fi
  else
    # Docker: installer-owned override next to upstream compose (never edits upstream file)
    OVERRIDE="$BACKEND_DIR/docker-compose.override.yml"
    if [ "$GPU_LIB" = rocm ]; then
      SERVICE=tabbyapi-rocm; DOCKERFILE="./docker/Dockerfile.rocm"
    else
      SERVICE=tabbyapi; DOCKERFILE="./docker/Dockerfile.cu13"
    fi
    {
      printf 'services:\n  %s:\n' "$SERVICE"
      printf '    ports:\n      - "%s:5000"\n' "$BACKEND_PORT"
      printf '    volumes:\n      - ../config.yml:/app/config.yml\n      - ../api_tokens.yml:/app/api_tokens.yml\n      - ../models:/app/models\n'
      if [ "$DOCKER_SOURCE" = pinned ]; then
        printf '    build:\n      context: ..\n      dockerfile: %s\n' "$DOCKERFILE"
        if [ "$GPU_LIB" = rocm ]; then printf '      args:\n        ROCM_TARGETS: "%s"\n' "$ROCM_TARGETS"; fi
      fi
    } > "$OVERRIDE"
    log "Wrote $OVERRIDE (service $SERVICE, source $DOCKER_SOURCE)"
    cd "$BACKEND_DIR/docker"
    if [ "$GPU_LIB" = rocm ]; then PROFILE_ARGS=(--profile rocm); else PROFILE_ARGS=(); fi
    docker compose -f docker-compose.yml -f ../docker-compose.override.yml up -d "${PROFILE_ARGS[@]}" || die "docker compose up failed; see 'docker compose logs'"
    LIMIT=300; [ "$DOCKER_SOURCE" = pinned ] && LIMIT=1800
    wait_health "$BACKEND_PORT" "$LIMIT" || die "Backend did not become healthy on port $BACKEND_PORT within ${LIMIT}s. Check $SUITE_DIR/logs and 'docker compose logs' in tabbyAPI/docker."
    cd "$SCRIPT_DIR"
  fi

  # ---- WebUI deps + build (always rebuild) ----
  log "Installing WebUI dependencies and building"
  (cd "$SCRIPT_DIR" && npm install --no-audit --no-fund) || die "npm install failed in ExllamaWebui"
  (cd "$SCRIPT_DIR" && npm run build) || die "npm run build failed in ExllamaWebui"
  [ -d "$SCRIPT_DIR/dist" ] || die "WebUI dist/ missing after build"
fi

# ---- Launch ----
if [ "$LAUNCH" -eq 1 ]; then
  BACKEND_DIR="$SUITE_DIR/tabbyAPI"
  [ -d "$BACKEND_DIR" ] || die "tabbyAPI/ not found in suite dir $SUITE_DIR (run without --launch-only first)"
  if [ "$METHOD" = docker ]; then
    (cd "$BACKEND_DIR/docker" && docker compose -f docker-compose.yml -f ../docker-compose.override.yml up -d) || die "docker compose up failed"
  else
    if [ "$OS" = windows ]; then VENV_PY="$BACKEND_DIR/venv/Scripts/python.exe"; else VENV_PY="$BACKEND_DIR/venv/bin/python"; fi
    [ -x "$VENV_PY" ] || die "venv python missing at $VENV_PY (run install first)"
    if curl -fsS "http://127.0.0.1:$BACKEND_PORT/health" >/dev/null 2>&1; then
      log "Backend already healthy on port $BACKEND_PORT"
    else
      log "Starting TabbyAPI backend (log: $SUITE_DIR/logs/tabbyapi.log)"
      (cd "$BACKEND_DIR" && nohup "$VENV_PY" main.py > "$SUITE_DIR/logs/tabbyapi.log" 2>&1 &)
    fi
  fi
  wait_health "$BACKEND_PORT" 180 || die "Backend did not become healthy on port $BACKEND_PORT within 180s. See $SUITE_DIR/logs/tabbyapi.log"
  log "Backend healthy at http://127.0.0.1:$BACKEND_PORT"

  ADMIN_KEY=""
  if [ -f "$BACKEND_DIR/api_tokens.yml" ]; then
    ADMIN_KEY="$(sed -n 's/^[[:space:]]*admin_key[[:space:]]*:[[:space:]]*//p' "$BACKEND_DIR/api_tokens.yml" | head -1 | tr -d '\r' | sed 's/^["'\'']//; s/["'\'']$//' || true)"
  fi
  log "Starting WebUI preview on http://localhost:5173 (log: $SUITE_DIR/logs/exllamawebui.log)"
  (cd "$SCRIPT_DIR" && nohup npm run preview > "$SUITE_DIR/logs/exllamawebui.log" 2>&1 &)

  ENC_KEY="$(printf '%s' "$ADMIN_KEY" | sed 's/%/%25/g; s/&/%26/g; s/#/%23/g; s/ /%20/g')"
  OPEN_URL="http://localhost:5173/#key=$ENC_KEY&baseUrl=http://127.0.0.1:$BACKEND_PORT"
  [ -n "$ADMIN_KEY" ] || OPEN_URL="http://localhost:5173/#baseUrl=http://127.0.0.1:$BACKEND_PORT"
  log "WebUI: http://localhost:5173"
  log "Open this link to finish (contains your admin key): $OPEN_URL"
  case "$OS" in
    windows) start "" "$OPEN_URL" >/dev/null 2>&1 || log "Browser open failed; use the URL above." ;;
    macos) open "$OPEN_URL" >/dev/null 2>&1 || log "Browser open failed; use the URL above." ;;
    linux) xdg-open "$OPEN_URL" >/dev/null 2>&1 || log "Browser open failed; use the URL above." ;;
  esac
else
  log "Install complete. Launch later with: ./install.sh --launch-only"
fi
