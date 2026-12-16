# API coverage audit

Contract: <https://theroyallab.github.io/tabbyAPI/> (Redoc; OpenAPI document
embedded in the page, extracted and diffed against `src/` for this audit) plus
the pinned backend source (`tabbyAPI/endpoints/core/router.py`,
`endpoints/OAI/router.py`, `endpoints/Kobold/router.py`) at the commit in
`compat.json`. Re-run on every upstream update (MAINTAINING.md step 2),
including a diff against the running pinned backend's `GET /openapi.json`.
First run: the running pinned backend's 46 operations were diffed against
this table and were identical to the published list (zero unmapped).

Alias paths call one canonical path only. Skip reasons below are the
pre-decided ones from the plan; new skips need a reason added here.

## OAI + core operations (46 published)

| Operation | UI page / control |
|---|---|
| GET /.well-known/serviceinfo | Admin overview (`/admin`) → Service info card |
| GET /health | Shell header alert (when unhealthy) + Admin overview (`/admin`) health badge |
| GET /metrics | Admin Metrics (`/admin/metrics`) → Fetch /metrics |
| GET /props | Status → Models tab (`/status?tab=models`) current model card (model_path, n_ctx) |
| GET /v1/auth/permission | Login screen (`/login`) Sign in + Shell sidebar connection badge |
| GET /v1/lora | Admin LoRA (`/admin/loras`) active badge + scaling |
| GET /v1/lora/list | Skip — alias of GET /v1/loras |
| GET /v1/loras | Admin LoRA (`/admin/loras`) table |
| GET /v1/model | Shell header model badge + Status → Models tab current model card |
| GET /v1/model/draft/list | Status → Models tab draft model select |
| GET /v1/model/embedding | Admin Embeddings (`/admin/embeddings`) loaded line |
| GET /v1/model/embedding/list | Admin Embeddings (`/admin/embeddings`) model select |
| GET /v1/model/list | Status → Models tab model list + search/path input |
| GET /v1/model/load_config | Status → Models tab load form values/YAML tab |
| GET /v1/model/load_options | Status → Models tab schema-driven load form |
| GET /v1/models | Skip — alias of GET /v1/model/list |
| GET /v1/sampling/override/list | Skip — alias of GET /v1/sampling/overrides |
| GET /v1/sampling/overrides | Chat (`/`) settings column → OverridePresetCard |
| GET /v1/status | Status → Live tab poll (1 s) |
| GET /v1/status/jobs/{request_id} | Status → Live tab job inspector Sheet |
| GET /v1/template/list | Skip — alias of GET /v1/templates |
| GET /v1/templates | Admin Templates (`/admin/templates`) table |
| POST /apply-template | Skip — alias of POST /v1/apply-template |
| POST /v1/apply-template | Admin Templates (`/admin/templates`) → Preview card |
| POST /v1/chat/completions | Chat (`/`) → Send (streaming, Ctrl+Enter) |
| POST /v1/completions | Notebook (`/notebook`) → Step / Generate (streaming) |
| POST /v1/continuations | Notebook (`/notebook`) → Continuations card options |
| POST /v1/decisions | Admin Decisions (`/admin/decisions`) → Run decisions |
| POST /v1/download | Status → Models → Add from Hugging Face → Download |
| POST /v1/embeddings | Admin Embeddings (`/admin/embeddings`) tester → Embed |
| POST /v1/lora/load | Admin LoRA (`/admin/loras`) per-row Load |
| POST /v1/lora/unload | Admin LoRA (`/admin/loras`) → Unload all |
| POST /v1/model/embedding/load | Admin Embeddings (`/admin/embeddings`) → Load |
| POST /v1/model/embedding/unload | Admin Embeddings (`/admin/embeddings`) → Unload |
| POST /v1/model/load | Status → Models tab → Load (SSE progress) |
| POST /v1/model/load_config/parse | Status → Models tab YAML tab → Parse |
| POST /v1/model/load_config/save | Status → Models tab → Save load config / Save YAML |
| POST /v1/model/unload | Status → Models tab current model card → Unload |
| POST /v1/sampling/override/switch | Chat (`/`) OverridePresetCard → Apply / Apply custom |
| POST /v1/sampling/override/unload | Chat (`/`) OverridePresetCard → Apply with preset None |
| POST /v1/status/jobs/{request_id}/cancel | Status → Live tab / job inspector Sheet → Cancel |
| POST /v1/systemone | Admin SystemOne (`/admin/systemone`) → Run SystemOne |
| POST /v1/template/switch | Admin Templates (`/admin/templates`) per-row Switch |
| POST /v1/template/unload | Admin Templates (`/admin/templates`) → Unload template |
| POST /v1/token/decode | Admin Tokens (`/admin/tokens`) → Decode card |
| POST /v1/token/encode | Admin Tokens (`/admin/tokens`) → Encode card (Text / Chat messages tabs) |

## Kobold operations (`endpoints/Kobold/router.py`, prefix `/api`)

| Operation | UI |
|---|---|
| GET /api/v1/model | Admin Kobold (`/admin/kobold`) probe + header |
| GET /api/v1/info/version | Admin Kobold (`/admin/kobold`) header |
| GET /api/extra/version | Admin Kobold (`/admin/kobold`) header |
| GET /api/v1/config/max_length | Admin Kobold (`/admin/kobold`) header (canonical) |
| GET /api/v1/config/max_context_length | Skip — alias of /api/v1/config/max_length |
| GET /api/extra/true_max_context_length | Skip — alias of /api/v1/config/max_length |
| GET /api/v1/config/soft_prompts_list | Admin Kobold (`/admin/kobold`) read-only readout (upstream stub: `{values: []}`) |
| GET /api/v1/config/soft_prompt | Skip — upstream stub returning `""`; list readout covers it |
| PUT /api/v1/config/soft_prompt | Skip — upstream stub, no-op |
| POST /api/v1/generate | Admin Kobold (`/admin/kobold`) → Generate |
| POST /api/extra/generate/stream | Admin Kobold (`/admin/kobold`) → Stream |
| POST /api/extra/abort | Admin Kobold (`/admin/kobold`) → Abort |
| GET /api/extra/generate/check | Admin Kobold (`/admin/kobold`) → Check |
| POST /api/extra/generate/check | Skip — alias handler of GET above |
| POST /api/extra/tokencount | Admin Kobold (`/admin/kobold`) → Count tokens |
| /api/latest/* (all above) | Skip — alias mount of /api/v1/* (+/extra), never called |

## Docs endpoints

| Operation | UI |
|---|---|
| GET /openapi.json | Skip (pre-decided) — the docs themselves; linked from Admin overview (`/admin`) |
| GET /redoc | Skip (pre-decided) — the docs themselves; linked from Admin overview (`/admin`) |

## Request shapes newly exposed

| Request shape | UI page / control |
|---|---|
| `stream_options.include_usage` on `POST /v1/chat/completions` | Chat (`/`) → Send (usage line with tok/s in the assistant footer) |
| `POST /v1/sampling/override/switch { overrides }` | Chat (`/`) OverridePresetCard → Apply custom (custom overrides JSON) |
| `POST /v1/token/encode` messages form (`messages` + `template_vars`) | Admin Tokens (`/admin/tokens`) → Encode card, Chat messages tab |
| `POST /v1/apply-template` `add_generation_prompt` | Admin Templates (`/admin/templates`) Preview card switch |
| `POST /v1/embeddings` `encoding_format` / `model`; `POST /v1/model/embedding/load` `embeddings_device` | Admin Embeddings (`/admin/embeddings`) tester + load device input |
| `POST /v1/download` `timeout` | Not exposed — Status → Models → Add from Hugging Face uses the server default |
| `POST /v1/decisions` / `POST /v1/systemone` optional `model` | Admin Decisions (`/admin/decisions`) / SystemOne (`/admin/systemone`) model inputs |
| `POST /v1/systemone` `chat_template_kwargs` | Admin SystemOne (`/admin/systemone`) chat_template_kwargs input |
| `POST /api/v1/generate` / stream `use_default_badwordsids` | Admin Kobold (`/admin/kobold`) use_default_badwordsids switch |

Zero unmapped published operations.
