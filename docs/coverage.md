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
| GET /.well-known/serviceinfo | Admin → Connection & health |
| GET /health | Shell banner + Admin → Connection & health |
| GET /metrics | Admin → Metrics |
| GET /props | Status → Model panel (model_path) |
| GET /v1/auth/permission | Shell (permission badge + gating) |
| GET /v1/lora | Admin → LoRA (active list) |
| GET /v1/lora/list | Skip — alias of GET /v1/loras |
| GET /v1/loras | Admin → LoRA list |
| GET /v1/model | Shell model name + Status current model |
| GET /v1/model/draft/list | Status → draft model select |
| GET /v1/model/embedding | Admin → Embeddings (loaded) |
| GET /v1/model/embedding/list | Admin → Embeddings list |
| GET /v1/model/list | Status → model list |
| GET /v1/model/load_config | Status → load form values/YAML |
| GET /v1/model/load_options | Status → schema-driven load form |
| GET /v1/models | Skip — alias of GET /v1/model/list |
| GET /v1/sampling/override/list | Skip — alias of GET /v1/sampling/overrides |
| GET /v1/sampling/overrides | Chat → sampler override preset switcher |
| GET /v1/status | Status → live poll (1 s) |
| GET /v1/status/jobs/{request_id} | Status → job inspector |
| GET /v1/template/list | Skip — alias of GET /v1/templates |
| GET /v1/templates | Admin → Templates |
| POST /apply-template | Skip — alias of POST /v1/apply-template |
| POST /v1/apply-template | Admin → Templates preview |
| POST /v1/chat/completions | Chat → Send (streaming) |
| POST /v1/completions | Notebook → Step / Generate (streaming) |
| POST /v1/continuations | Notebook → Continuations panel |
| POST /v1/decisions | Admin → Decisions tester |
| POST /v1/download | Admin → Download model |
| POST /v1/embeddings | Admin → Embeddings tester |
| POST /v1/lora/load | Admin → LoRA load selected |
| POST /v1/lora/unload | Admin → LoRA unload all |
| POST /v1/model/embedding/load | Admin → Embeddings load |
| POST /v1/model/embedding/unload | Admin → Embeddings unload |
| POST /v1/model/load | Status → Load (SSE progress) |
| POST /v1/model/load_config/parse | Status → YAML Parse |
| POST /v1/model/load_config/save | Status → Save / Save YAML |
| POST /v1/model/unload | Status → Unload |
| POST /v1/sampling/override/switch | Chat → preset Switch |
| POST /v1/sampling/override/unload | Chat → preset Unload |
| POST /v1/status/jobs/{request_id}/cancel | Status → inspector Cancel |
| POST /v1/systemone | Admin → SystemOne tester |
| POST /v1/template/switch | Admin → Templates Switch |
| POST /v1/template/unload | Admin → Templates Unload |
| POST /v1/token/decode | Admin → Tokens decode |
| POST /v1/token/encode | Admin → Tokens encode |

## Kobold operations (`endpoints/Kobold/router.py`, prefix `/api`)

| Operation | UI |
|---|---|
| GET /api/v1/model | Admin → Kobold probe + header |
| GET /api/v1/info/version | Admin → Kobold header |
| GET /api/extra/version | Admin → Kobold header |
| GET /api/v1/config/max_length | Admin → Kobold header (canonical) |
| GET /api/v1/config/max_context_length | Skip — alias of /api/v1/config/max_length |
| GET /api/extra/true_max_context_length | Skip — alias of /api/v1/config/max_length |
| GET /api/v1/config/soft_prompts_list | Admin → Kobold read-only readout (upstream stub: `{values: []}`) |
| GET /api/v1/config/soft_prompt | Skip — upstream stub returning `""`; list readout covers it |
| PUT /api/v1/config/soft_prompt | Skip — upstream stub, no-op |
| POST /api/v1/generate | Admin → Kobold Generate |
| POST /api/extra/generate/stream | Admin → Kobold Stream |
| POST /api/extra/abort | Admin → Kobold Abort |
| GET /api/extra/generate/check | Admin → Kobold Check |
| POST /api/extra/generate/check | Skip — alias handler of GET above |
| POST /api/extra/tokencount | Admin → Kobold token count |
| /api/latest/* (all above) | Skip — alias mount of /api/v1/* (+/extra), never called |

## Docs endpoints

| Operation | UI |
|---|---|
| GET /openapi.json | Skip (pre-decided) — the docs themselves; linked from Admin health panel |
| GET /redoc | Skip (pre-decided) — the docs themselves; linked from Admin health panel |

Zero unmapped published operations.
