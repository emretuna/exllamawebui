// Hand-written mirrors of the pinned TabbyAPI pydantic models. Keep in sync
// per MAINTAINING.md; do not invent fields.

export interface UsageStats {
  prompt_tokens?: number
  completion_tokens?: number
  total_tokens?: number
  prompt_tokens_details?: { cached_tokens?: number }
  completion_tokens_details?: { reasoning_tokens?: number }
  [k: string]: unknown
}

export interface ChatContentPart {
  type: 'text' | 'image_url'
  text?: string
  image_url?: { url: string }
}

export interface ChatMessageIn {
  role: string
  content: string | ChatContentPart[] | null
  reasoning_content?: string | null
}

// --- Chat / completion streaming chunks ---
export interface ChatStreamChoice {
  delta?: { content?: string | null; reasoning_content?: string | null; reasoning?: string | null; role?: string }
  finish_reason?: string | null
  [k: string]: unknown
}
export interface ChatStreamChunk {
  choices?: ChatStreamChoice[]
  usage?: UsageStats | null
  error?: { message?: string } | string | null
  [k: string]: unknown
}
export interface CompletionStreamChoice {
  text?: string
  index?: number
  finish_reason?: string | null
  eos_reason?: string | null
  stop_str?: string | null
  [k: string]: unknown
}
export interface CompletionStreamChunk {
  choices?: CompletionStreamChoice[]
  usage?: UsageStats | null
  error?: { message?: string } | string | null
  timings?: CompletionTimings | null
  prompt_progress?: { processed_tokens?: number; total_tokens?: number; processed?: number; total?: number; [k: string]: unknown } | null
  [k: string]: unknown
}
export interface CompletionTimings {
  predicted_n?: number
  predicted_per_second?: number
  prompt_n?: number
  cache_n?: number
  prompt_per_second?: number
  [k: string]: unknown
}

// --- core model ---
export interface ModelCardParameters {
  max_seq_len?: number | null
  cache_size?: number | null
  cache_mode?: string | null
  rope_scale?: number | null
  rope_alpha?: number | null
  max_batch_size?: number | null
  chunk_size?: number | null
  prompt_template?: string | null
  use_vision?: boolean | null
  draft?: ModelCard | null
  [k: string]: unknown
}
export interface ModelCard {
  id: string
  object?: string
  created?: number
  owned_by?: string
  parameters?: ModelCardParameters | null
  meta?: { n_ctx_train?: number; n_ctx?: number | null; n_vocab?: number; n_embd?: number; size?: number } | null
  max_model_len?: number | null
  [k: string]: unknown
}
export interface ModelList {
  object?: string
  data: ModelCard[]
}
export interface ModelPropsResponse {
  total_slots?: number
  model_path?: string
  chat_template?: string
  default_generation_settings: { n_ctx: number }
  modalities?: { vision?: boolean }
  [k: string]: unknown
}
export interface ModelLoadResponse {
  model_type?: string
  module?: number
  modules?: number
  status?: string
  [k: string]: unknown
}
export interface ModelLoadConfigResponse {
  model_name: string
  has_tabby_config: boolean
  settings: Record<string, unknown>
  sources: Record<string, unknown>
  ignored: string[]
  yaml: string
}
export interface ModelStartupResponse {
  model_name: string | null
}
export interface EmbeddingModelLoadRequest {
  embedding_model_name: string
  embeddings_device?: string | null
}

// --- status ---
export interface StatusJob {
  request_id: string
  label: string
  stage: string
  prompt_tokens: number
  cached_tokens: number
  prefill_tokens: number
  gen_tokens: number
  resume_tokens: number
  resume_total: number
  tokens_per_second?: number | null
  duration: number
  waiting_for?: number | null
  text_length: number
  finish_reason?: string | null
  can_cancel: boolean
}
export interface StatusResponse {
  jobs: StatusJob[]
  recent: StatusJob[]
  completed: number
  generated_tokens: number
  generated_seconds: number
  prefilled_tokens: number
  job_text?: boolean
  model?: string | null
  cache?: Record<string, unknown> | null
  backend?: Record<string, unknown> | null
}
export interface StatusJobText {
  request_id: string
  offset: number
  text: string
  text_length: number
  finished: boolean
  finish_reason?: string | null
  prompt?: string | null
}
export interface LoadOptionField {
  name: string
  type: string
  default?: unknown
  description?: string | null
  choices?: string[] | null
  free?: boolean
  min?: number | null
  max?: number | null
  step?: number | null
}
export interface LoadOptionGroup {
  name: string
  section: string // "model" | "draft_model"
  fields: LoadOptionField[]
}
export interface LoadOptionsSchemaResponse {
  groups: LoadOptionGroup[]
}

// --- LoRA / templates / tokens / download / auth / health ---
export interface LoraCard {
  id: string
  object?: string
  created?: number
  owned_by?: string
  scaling?: number | null
}
export interface LoraList {
  object?: string
  data: LoraCard[]
}
export interface LoraLoadRequest {
  loras: { name: string; scaling?: number | null }[]
  skip_queue?: boolean
}
export interface LoraLoadResponse {
  success: string[]
  failure: string[]
}
export interface TemplateList {
  object?: string
  data: string[]
}
export interface TokenEncodeRequest {
  text: string
  add_bos_token?: boolean
  encode_special_tokens?: boolean
  decode_special_tokens?: boolean
}
export interface TokenEncodeResponse {
  tokens: number[]
  length: number
}
export interface TokenDecodeRequest {
  tokens: number[]
  add_bos_token?: boolean
  encode_special_tokens?: boolean
  decode_special_tokens?: boolean
}
export interface TokenDecodeResponse {
  text: string
}
export interface DownloadRequest {
  repo_id: string
  repo_type?: string
  folder_name?: string | null
  revision?: string | null
  token?: string | null
  include?: string[]
  exclude?: string[]
}
export interface DownloadResponse {
  download_path: string
}
export interface DownloadCancelResponse {
  cancelled: boolean
}
export interface AuthPermissionResponse {
  permission: string
}
export interface HealthIssue {
  [k: string]: unknown
}
export interface HealthCheckResponse {
  status: string
  issues: HealthIssue[]
}
export interface SamplerOverrideListResponse {
  presets?: string[] | null
  selected_preset?: string | null
  overrides?: Record<string, unknown>
  model_preset?: string | null
  model_overrides?: Record<string, unknown>
  [k: string]: unknown
}

// --- embeddings ---
export interface EmbeddingsRequest {
  input: string[]
  encoding_format?: string
  model?: string | null
}
export interface EmbeddingObject {
  object?: string
  embedding: number[] | string
  index: number
}
export interface EmbeddingsResponse {
  object?: string
  data: EmbeddingObject[]
  model: string
  usage: UsageStats
}

// --- continuations ---
export interface ContinuationsRequest {
  prompt: string
  max_options?: number
  max_branch_tokens?: number
  [k: string]: unknown
}
export interface ContinuationOption {
  text: string
  first: string
  token_ids: number[]
  healed?: boolean
  prob: number
  end: string
}
export interface ContinuationsResponse {
  options: ContinuationOption[]
  candidates: number
  truncated: boolean
  prompt_tokens: number
  cached_tokens: number
  generated_tokens: number
  time: number
}

// --- decisions ---
export type DecisionQuestion =
  | { type: 'predicate'; instructions: string; name?: string }
  | { type: 'choice'; instructions: string; name?: string; choices: { value: string; description?: string }[] }
  | { type: 'score'; instructions: string; name?: string; levels: { label: string; description?: string }[] }
export interface DecisionRequest {
  model?: string | null
  input: string
  questions: DecisionQuestion[]
  safety_identifier?: string
}
export interface PredicateAnswer {
  type: 'predicate'
  name?: string | null
  probability: number
}
export interface ChoiceAnswer {
  type: 'choice'
  name?: string | null
  choice: string | boolean
  probabilities: { value: string | boolean; probability: number }[]
  confidence: number
}
export interface ScoreAnswer {
  type: 'score'
  name?: string | null
  score: number
  probabilities: { value: number; label: string; probability: number }[]
  confidence: number
}
export type DecisionAnswer = PredicateAnswer | ChoiceAnswer | ScoreAnswer
export interface DecisionResponse {
  model: string
  answers: DecisionAnswer[]
  usage: {
    input_tokens: number
    input_tokens_details?: { cached_tokens?: number; cache_write_tokens?: number }
    output_tokens: number
    output_tokens_details?: { reasoning_tokens?: number }
    total_tokens: number
  }
}

// --- systemone ---
export interface SystemOneRequest {
  model?: string | null
  state: unknown
  questions: Record<string, { type: string; instructions?: unknown; criteria?: unknown }>
  instructions?: string | null
  chat_template_kwargs?: Record<string, unknown> | null
}
export interface SystemOneResponse {
  model: string
  answers: Record<string, Record<string, unknown>>
  usage: { input_tokens: number; output_tokens: number }
  diagnostics: Record<string, { label_mass: number; argmax_is_label: boolean }>
}

// --- kobold ---
export interface KoboldGenerateRequest {
  prompt: string
  genkey?: string | null
  [k: string]: unknown
}
export interface KoboldGenerateResponse {
  results: { text: string }[]
}
export interface KoboldStreamChunk {
  token?: string
  [k: string]: unknown
}

// --- samplers.json schema (copied verbatim from builtin UI) ---
export interface SamplerParamDef {
  key: string
  label: string
  type: 'int' | 'float' | 'bool' | 'lines' | 'ints' | 'json' | 'text' | 'string'
  min?: number
  max?: number
  step?: number
  default?: unknown
  raw_default?: unknown
  mode?: string
  hint?: string
}
export interface SamplerGroupDef {
  name: string
  open?: boolean
  mode?: string
  params: SamplerParamDef[]
}
export interface SamplersSchema {
  _comment?: string
  groups: SamplerGroupDef[]
}
