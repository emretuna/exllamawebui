# ExllamaWebui

A React frontend for a local [TabbyAPI](https://github.com/theroyallab/tabbyAPI) server (ExLlamaV3, OpenAI-compatible). It covers chat, notebook, and status, plus admin panels for adapters, templates, tokens, embeddings, decisions, metrics, and Kobold. The built-in TabbyAPI UI at `/ui/` keeps working alongside this app.

## Screenshots

| Live status: completed jobs, token counters, throughput, and KV-cache stats | Add from Hugging Face: search EXL3 models and download them to the server's model folder |
|---|---|
| ![Live status tab](assets/Screenshot_1.jpeg) | ![Hugging Face model browser](assets/Screenshot_2.jpeg) |

## Install (one-liner)

```bash
curl -fsSL https://raw.githubusercontent.com/emretuna/exllamawebui/main/install.sh | bash
```

Windows: run this inside **Git Bash** (not PowerShell/cmd). The installer is a bash script. Linux: any terminal. The one-liner creates `./exllamawebui/` in your current directory (run it elsewhere and you get a second suite there) holding `config.toml`, `ExllamaWebui/`, and `tabbyAPI/`, then asks a handful of questions and opens the dashboard.

Alternative: clone first (the suite dir is then the clone's parent folder):

```bash
git clone https://github.com/emretuna/exllamawebui.git
cd ExllamaWebui
./install.sh
```

`install.sh` asks up front (every answer also has a flag; impatient users can press Enter through everything, or pass `--yes`):

1. How it runs: `[1]` no Docker (recommended) · `[2]` TabbyAPI in Docker,
   dashboard on this PC · `[3]` TabbyAPI and dashboard in Docker
2. GPU library (`cu12` / `cu13` / `rocm`; Docker ROCm also asks for gfx targets)
3. TabbyAPI API port: clients such as SillyTavern connect to this (default 5000)
4. Dashboard port: `http://localhost:<port>` in your browser (default 5173)
5. Admin key for the dashboard (Enter = generate a random key)
6. Open the dashboard when done? (default yes)

It then provisions missing prerequisites (Git; Node.js ≥ 20 for the host dashboard; Python 3.12 for native installs; or Docker), clones TabbyAPI at the pinned compatible commit (see `compat.json`), renders `tabbyAPI/config.yml` + `tabbyAPI/api_tokens.yml` from `config.toml`, builds and launches everything, and opens the dashboard. The installer stores answers in `<suite>/config.toml`, the single user-facing config (precedence: flag > `config.toml` > default):

```toml
# ExllamaWebui suite config. Edit, then run ./start.sh (or ./install.sh) to apply.
# More TabbyAPI options: tabbyAPI/config.yml · detailed settings: the dashboard's Admin pages.

[tabbyapi]
port = 5000          # API port: what clients (SillyTavern, apps, scripts) connect to
host = "127.0.0.1"   # "0.0.0.0" = reachable from other devices on your network
api_key = ""         # empty = the random key generated at install (see tabbyAPI/api_tokens.yml)
admin_key = ""       # empty = generated at install; the dashboard signs in with it

[webui]
port = 5173          # dashboard: http://localhost:<port>

[install]
method = "native"    # "native" = no Docker · "docker" = TabbyAPI in Docker, dashboard on this PC · "docker-all" = both in Docker
gpu_lib = "cu12"     # "cu12" | "cu13" | "rocm" (rocm: Linux only)
rocm_targets = ""    # rocm only, e.g. "gfx1100" or "gfx1100,gfx1201"; required for Docker + rocm
docker_source = "pinned"   # "pinned" = build the tested TabbyAPI commit · "published" = ghcr.io image
launch = true        # open the dashboard after install/start
```

On launch, the installer detects the server PC's graphics card (GPU) and its VRAM (video memory), RAM (system memory), CPU, and core count. The dashboard shows them in a spec card and uses them for fit badges and recommendations.

Edit `config.toml`, then relaunch (re-renders TabbyAPI's config and the dashboard's runtime API URL without reinstalling):

```bash
cd <suite> && ./start.sh
```

Update flow: re-run the one-liner (it fast-forwards the existing checkout), or `git pull` in `ExllamaWebui/` and `./start.sh`; run `./install.sh` when the pinned backend or dependencies should be refreshed.

Flags (`./install.sh --help` for the full list):

| Flag | Default | Meaning |
|---|---|---|
| `--method native\|docker\|docker-all` | `native` | no Docker · TabbyAPI in Docker · both in Docker |
| `--gpu-lib cu12\|cu13\|rocm` | `cu12` (`rocm` on Linux with `/dev/kfd`) | GPU library |
| `--rocm-targets "<gfx…>"` | none | required for Docker + ROCm |
| `--host H` | `127.0.0.1` | bind host for API and dashboard |
| `--api-port N` | `5000` | TabbyAPI API port (clients connect here) |
| `--webui-port N` | `5173` | dashboard port |
| `--api-key K` / `--admin-key K` | generated at install | TabbyAPI keys (see `tabbyAPI/api_tokens.yml`) |
| `--docker-source pinned\|published` | `pinned` | build the tested commit, or the ghcr.io image |
| `--install-dir DIR` | suite dir | where the suite lives |
| `--yes` | none | all defaults, fully unattended |
| `--no-launch` | none | install/build only, do not launch or open the browser |
| `--launch-only` | none | only (re)render configs and launch (what `start.sh` runs) |
| `--reconfigure` | none | re-ask the questions instead of `config.toml` values |

Docker notes: needs Compose ≥ 2.24.4 (Docker Desktop 4.27+) for the port override. On Windows, Docker Desktop is a GUI app. The installer can install it but cannot reliably start its daemon; it polls for 120 s, then prints start instructions. ROCm (native or Docker) is Linux-only.

## Manual / dev run

Against an already-running TabbyAPI (start it per TabbyAPI's own docs, e.g. `start.bat`/`start.py`; default `http://127.0.0.1:5000`):

```bash
npm ci
npm run dev        # http://localhost:5173
npm run build      # production build into dist/
npm run preview    # serve the build on http://localhost:5173
npm run test       # unit tests (API client / SSE)
npm run lint
```

## Connection setup

If an install rewrites `tabbyAPI/config.yml` or `api_tokens.yml`, it keeps the previous contents as `config.yml.bak` / `api_tokens.yml.bak` (restore with `cp tabbyAPI/config.yml.bak tabbyAPI/config.yml`). A failed render restores them automatically.

The app stores settings (`baseUrl`, `apiKey`, markdown mode) in `localStorage` under `tabby-ui.settings`, the same key the built-in UI uses, so keys carry over between the two clients. This app's own theme choice (System/Light/Dark, header menu) is stored separately under `exllamawebui.theme`; the built-in UI's `theme` value is preserved unchanged.

The app stores chats under `exllamawebui.chat.v2` (images in IndexedDB) and migrate automatically from the v1 format on first launch. Send a chat with Ctrl+Enter (Enter inserts a newline).

- Easiest: open the `http://localhost:5173/#key=<admin key>` link the
  installer opens in your browser (no key is printed). The API URL now comes
  from `config.toml` via the dashboard's runtime config, so a plain bookmark
  of `http://localhost:5173/` works too. The `#key=` fragment is adopted,
  persisted, and stripped from the address bar.
- Or use **Connection** in the header: set the base URL (default
  `http://127.0.0.1:5000`, or the configured API URL) and your API/admin key.

For the browser to call the backend cross-origin, TabbyAPI's `network.allowed_origins` must permit the WebUI origin. The installer manages it from `config.toml` (`webui.port`/`tabbyapi.host`), writing `["http://localhost:<webui_port>", "http://127.0.0.1:<webui_port>"]` (plus the host origin when the host is not loopback) into `tabbyAPI/config.yml` on every install/start. If chats fail with network errors, check that setting and restart TabbyAPI.

Toggling **Connection → Expose outside this machine (0.0.0.0)** persists `network.host` to `tabbyAPI/config.yml` and `config.toml`, then rebinds TabbyAPI to the new address in-process automatically; the loaded model stays in memory. The dashboard waits for the backend to answer on the new listener and reports the Tailscale URL when available.

### Startup model

Starring a model in **Server & models → Models** writes its name to `model.model_name` in `tabbyAPI/config.yml` via `POST /v1/model/startup`, so TabbyAPI loads it on the next server start (`./start.sh`). The most recently starred model is the startup model; unstarring it falls back to the next most recent star, or clears `model_name` when none remain. An existing browser star seeds an empty `model_name` the next time the dashboard opens with the admin key.

### API key vs admin key

- **API key**: chat, notebook, status polling, lists (limited to the loaded
  object), tokens, embeddings tester, decisions/SystemOne, Kobold, metrics.
- **Admin key**: additionally model load/unload/save, LoRA load/unload,
  template switch/unload, embedding load/unload, download, sampler-override
  switching, and status job cancel/inspect. Admin actions are disabled with
  an “Admin key required” hint when the key is not admin. With
  `disable_auth` on the server, the permission endpoint reports admin.

## Sign in

Opening the app shows a sign-in screen before any dashboard content. A TabbyAPI key is required for every request: the admin key also unlocks model loading and downloads, an api key is enough for chat (keys are in `api_tokens.yml` in the TabbyAPI folder, and the server prints both when it starts). **Keep me signed in for 30 days** stores the login in the browser for 30 days; left unchecked, the login lasts until the browser is closed and is kept in `sessionStorage` only (never written to `localStorage`). The `#key=<admin key>` link the server/installer prints is a one-click remembered login (30 days). A key already saved by the built-in UI stays signed in. Use **Sign out** in the header to end the session.

## Security

- **Where keys live**: the key is kept in memory and in `tabby-ui.settings` (`localStorage`, shared with the built-in UI) or in `exllamawebui.session` (`localStorage` for a remembered login, `sessionStorage` otherwise). The `#key=` link is persisted and stripped from the address bar on load. Chats are stored unencrypted in `localStorage`/IndexedDB: anyone with access to the browser profile can read them.
- **Admin authorization is server-side**: TabbyAPI checks the admin key on admin routes (`check_admin_key`); the dashboard's "Admin key required" hints gate convenience only. Use an api key for inference-only clients, and rotate keys in `tabbyAPI/api_tokens.yml` if one may have leaked.
- **Content Security Policy**: the production build injects a CSP meta tag (`vite.config.ts`): scripts from the app origin only, `object-src 'none'`, images limited to self/data/blob. `connect-src` stays `http: https:` because the TabbyAPI base URL is runtime-configurable and the model browser calls huggingface.co. The dev server is exempt (React refresh needs inline scripts). CSP is defense in depth, not a substitute for not exposing the server.
- **Binding to `0.0.0.0`** (`--host 0.0.0.0`, the Connection toggle, or `host = "0.0.0.0"` in `config.toml`) makes TabbyAPI **and** the dashboard reachable from every device on the network, not just this machine. Anyone who can reach the dashboard can try keys; anyone with the admin key can load models, change samplers, and download files. Do not expose it on untrusted networks (cafés, offices, guest Wi-Fi) without a firewall.

### Restricting access to Tailscale only

Tailscale gives encrypted device-to-device access without opening ports to the internet; combine it with a firewall so only Tailscale peers (100.64.0.0/10) can connect:

- **Linux (ufw)**: `sudo ufw default deny incoming && sudo ufw allow in on tailscale0 && sudo ufw enable` (allows everything only over the Tailscale interface; narrow with `to any port 5000 proto tcp` / `port 5173`).
- **Windows (PowerShell, admin)**: restrict the inbound rules for ports 5000 and 5173 to the Tailscale range:
  ```powershell
  New-NetFirewallRule -DisplayName "TabbyAPI (Tailscale)" -Direction Inbound -Protocol TCP -LocalPort 5000,5173 -RemoteAddress 100.64.0.0/10 -Action Allow
  ```
  and block the same ports from other addresses, or leave the default inbound-deny profile as is.
- **Tailscale ACLs** can additionally limit which devices may reach this machine at all (admin console → Access controls).
- For HTTPS over Tailscale, `tailscale serve --bg 5173` (and 5000 for the API) terminates TLS on the tailnet name; then set the base URL to the `https://<machine>.<tailnet>.ts.net` origin.

## Pinned backend compatibility

`compat.json` pins the TabbyAPI commit this WebUI release is tested against (`webuiVersion` 1.0.0 → TabbyAPI `9c601088440e225979cc217473a767878beb024b`). TabbyAPI has no git tags, so compatibility is pinned by commit SHA. The Admin → health panel shows the pin; the running backend's commit is not exposed by its serviceinfo, so no match/mismatch is claimed there. See `MAINTAINING.md` for the upstream-alignment procedure.

## Feature map

| Page | What it does | TabbyAPI endpoints |
|---|---|---|
| `/` Chat | Streaming chat, sessions (browser-local), images, sampler panel, override presets | `POST /v1/chat/completions`, `GET /v1/sampling/overrides`, `POST /v1/sampling/override/switch|unload` |
| `/notebook` | Raw-text editor, Step/Generate, continuations | `POST /v1/completions`, `POST /v1/continuations` |
| `/status` | Live tab (jobs/cache/token rates, job inspector sheet) and Models tab (schema-driven model load/unload/save, YAML load-config box, stars that load on server start, Add from Hugging Face (exllamav3 search, optional Turboderp EXL3 collection-only toggle with per-quant branch picker/sizes, download to the server's model folder, cancel an active download with partial-file cleanup)) | `GET /v1/status`, `GET /v1/status/jobs/{id}` (+cancel), `GET/POST /v1/model*`, `GET /props`, `POST /v1/download`, `POST /v1/download/cancel` |
| `/admin` | Health/serviceinfo overview | `/health`, `/.well-known/serviceinfo`, `/openapi.json`, `/redoc` |
| `/admin/loras` | LoRA list, per-LoRA load with scaling, unload all | `/v1/loras`, `/v1/lora`, `/v1/lora/load|unload` |
| `/admin/templates` | Templates, switch/unload, apply-template preview | `/v1/templates`, `/v1/template/switch|unload`, `/v1/apply-template` |
| `/admin/tokens` | Token encode (text or chat messages) and decode | `/v1/token/encode`, `/v1/token/decode` |
| `/admin/embeddings` | Embedding model load/unload and tester | `/v1/model/embedding*`, `/v1/embeddings` |
| `/admin/download` | Redirects to `/status?tab=models` | n/a |
| `/admin/decisions` | Decisions tester (predicate/choice/score) | `/v1/decisions` |
| `/admin/systemone` | SystemOne tester | `/v1/systemone` |
| `/admin/metrics` | Raw `/metrics` output | `/metrics` |
| `/admin/kobold` | Kobold probe, generate/stream/abort/check, token count | `/api/v1/*`, `/api/extra/*` |

Full operation-by-operation mapping (including pre-decided alias/stub skips): [`docs/coverage.md`](docs/coverage.md).

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for development setup, required checks (`build`/`test`/`lint`), UI conventions, and the pinned-backend/patch workflow.

## Coexistence with the built-in UI

`network.web_ui: true` in TabbyAPI keeps the built-in `/ui/` client working. Both share `tabby-ui.settings`; chat sessions/notebook text in this WebUI are browser-local under `exllamawebui.*` keys and don't touch built-in storage.
