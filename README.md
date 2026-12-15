# ExllamaWebui

A React frontend for a local [TabbyAPI](https://github.com/theroyallab/tabbyAPI)
inference server (ExLlamaV3, OpenAI-compatible). It covers the built-in UI's
chat/notebook/status surface plus admin panels for LoRA, templates, tokens,
embeddings, Hugging Face download, decisions/SystemOne, metrics/health, and
the Kobold API. The built-in TabbyAPI UI at `/ui/` is unchanged and keeps
working alongside this app.

## Quick install (unattended script)

```bash
git clone https://github.com/emretuna/exllamawebui.git
cd ExllamaWebui
./install.sh
```

Windows: run this inside **Git Bash** (not PowerShell/cmd) — the installer is a
bash script. macOS/Linux: any terminal.

`install.sh` asks up front (every answer also has a flag, and answers are
remembered in `<suite>/.exllamawebui-install.env`):

1. Install method: native Python venv, or Docker
2. GPU library (`cu12` / `cu13` / `rocm`; Docker ROCm also asks for gfx targets)
3. Docker only: build the pinned source, or use the published ghcr.io image
4. Backend port (default 5000)
5. Launch and open the WebUI when done? (default yes)

It then provisions missing prerequisites (Git, Node.js ≥ 20, Python 3.12 for
native installs, or Docker), clones TabbyAPI at the pinned compatible commit
(see `compat.json`) side-by-side in a suite layout (`ExllamaWebui/` +
`tabbyAPI/` in one parent folder), installs dependencies, writes a minimal
`tabbyAPI/config.yml` only if none exists, builds the WebUI, launches both,
and opens the browser at the pre-authenticated URL
(`http://localhost:5173/#key=…&baseUrl=…`).

Useful flags: `./install.sh --yes` (all defaults, fully unattended),
`--method docker --docker-source pinned`, `--backend-port 5001`,
`--no-launch`, `--reconfigure`. Relaunch later without reinstalling:

```bash
./install.sh --launch-only
```

Update flow: `git pull` in `ExllamaWebui/`, then `./install.sh` — remembered
choices make it unattended: the backend is synced to the new pinned commit,
dependencies are refreshed, the WebUI is rebuilt, and both relaunch with the
browser reopened.

Docker note: on Windows/macOS Docker Desktop is a GUI app — the installer can
install it but cannot reliably start its daemon; it polls for 120 s, then
prints start instructions. ROCm (native or Docker) is Linux-only.

## Manual / dev run

Against an already-running TabbyAPI (start it per TabbyAPI's own docs, e.g.
`start.bat`/`start.py`; default `http://127.0.0.1:5000`):

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build into dist/
npm run preview    # serve the build on http://localhost:5173
npm run test       # unit tests (API client / SSE)
npm run lint
```

## Connection setup

Settings (`baseUrl`, `apiKey`, theme, markdown mode) are stored in
`localStorage` under `tabby-ui.settings` — the same key/shape the built-in UI
uses, so keys carry over between the two clients.

- Easiest: open the `http://localhost:5173/#key=<admin key>&baseUrl=…` link
  the installer prints (also the form TabbyAPI prints at startup for `/ui/`).
  The fragment is adopted, persisted, and stripped from the address bar.
- Or use **Connection** in the top bar: set the base URL (default
  `http://127.0.0.1:5000`) and your API/admin key.

For the browser to call the backend cross-origin, TabbyAPI's
`network.allowed_origins` must permit the WebUI origin. The installer writes
`allowed_origins: ["http://localhost:5173"]` into a fresh `config.yml`; for a
purely local setup `["*"]` (the TabbyAPI default) also works. If chats fail
with network errors, check that setting and restart TabbyAPI.

### API key vs admin key

- **API key**: chat, notebook, status polling, lists (limited to the loaded
  object), tokens, embeddings tester, decisions/SystemOne, Kobold, metrics.
- **Admin key**: additionally model load/unload/save, LoRA load/unload,
  template switch/unload, embedding load/unload, download, sampler-override
  switching, and status job cancel/inspect. Admin actions are disabled with
  an “Admin key required” hint when the key is not admin. With
  `disable_auth` on the server, the permission endpoint reports admin.

## Pinned backend compatibility

`compat.json` pins the TabbyAPI commit this WebUI release is tested against
(`webuiVersion` 1.0.0 → TabbyAPI `9c601088440e225979cc217473a767878beb024b`).
TabbyAPI has no git tags, so compatibility is pinned by commit SHA. The
Admin → health panel shows the pin; the running backend's commit is not
exposed by its serviceinfo, so no match/mismatch is claimed there. See
`MAINTAINING.md` for the upstream-alignment procedure.

## Feature map

| Page | What it does | TabbyAPI endpoints |
|---|---|---|
| `/` Chat | Streaming chat, sessions (browser-local), images, sampler panel, override presets | `POST /v1/chat/completions`, `GET /v1/sampling/overrides`, `POST /v1/sampling/override/switch|unload` |
| `/notebook` | Raw-text editor, Step/Generate, continuations | `POST /v1/completions`, `POST /v1/continuations` |
| `/status` | Live jobs/cache/token rates, job inspector, schema-driven model load/unload/save, YAML load-config box | `GET /v1/status`, `GET /v1/status/jobs/{id}` (+cancel), `GET/POST /v1/model*`, `GET /props` |
| `/admin` | Health/serviceinfo, LoRA, templates + apply-template preview, tokens, embeddings, HF download, decisions, SystemOne, metrics, Kobold tester | `/health`, `/.well-known/serviceinfo`, `/metrics`, `/v1/lora*`, `/v1/template*`, `/v1/apply-template`, `/v1/token/*`, `/v1/model/embedding*`, `/v1/embeddings`, `/v1/download`, `/v1/decisions`, `/v1/systemone`, `/api/v1/*`, `/api/extra/*` |

Full operation-by-operation mapping (including pre-decided alias/stub skips):
[`docs/coverage.md`](docs/coverage.md).

## Coexistence with the built-in UI

`network.web_ui: true` in TabbyAPI keeps the built-in `/ui/` client working.
Both share `tabby-ui.settings`; chat sessions/notebook text in this WebUI are
browser-local under `exllamawebui.*` keys and don't touch built-in storage.
