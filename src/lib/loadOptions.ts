const FIELD_ACRONYMS: Record<string, string> = {
  gpu: 'GPU', cpu: 'CPU', kv: 'KV', moe: 'MoE', rope: 'RoPE', mtp: 'MTP', ram: 'RAM', vram: 'VRAM', ngram: 'n-gram',
}

/** `max_seq_len` -> `Max seq len`, `gpu_split_auto` -> `GPU split auto`. Machine name stays visible next to it in the UI. */
export function humanizeFieldLabel(name: string): string {
  const words = name.split('_').map((w) => FIELD_ACRONYMS[w] ?? w)
  const joined = words.join(' ')
  return joined.charAt(0).toUpperCase() + joined.slice(1)
}

/**
 * True only when a load error evidences missing weight files (an incomplete
 * download) — e.g. ExLlamaV3's "Required tensor … not found in any
 * *.safetensors file". Settings/runtime failures (VRAM, OOM, templates,
 * config) must NOT mark a complete model incomplete.
 */
export function isIncompleteModelError(message: string): boolean {
  return (
    /required tensor\b.*\bnot found\b/i.test(message) ||
    /not (found|present) in any .*\.safetensors/i.test(message) ||
    /missing.*\.safetensors/i.test(message) ||
    /(no such file|does not exist).*\.(safetensors|json)\b/i.test(message) ||
    /\.(safetensors|json)\b.*(no such file|does not exist)/i.test(message)
  )
}

/**
 * Cross-field check for the essential context pair. Returns a user-facing
 * problem, or null. Unset cache_size is fine (backend defaults it to
 * max_seq_len); max_seq_len -1 (fetch from config) skips the comparison.
 */
export function validateContextSizes(maxSeqLen: unknown, cacheSize: unknown): string | null {
  const cache = typeof cacheSize === 'number' && Number.isFinite(cacheSize) ? cacheSize : null
  if (cache === null) return null
  const max = typeof maxSeqLen === 'number' && Number.isFinite(maxSeqLen) && maxSeqLen > 0 ? maxSeqLen : null
  if (max !== null && cache < max) {
    return `Cache size (${cache.toLocaleString()}) is smaller than Max seq len (${max.toLocaleString()}). Set Cache size to at least ${max.toLocaleString()}, or leave it unset to match Max seq len.`
  }
  if (cache % 256 !== 0) {
    return `Cache size must be a multiple of 256 (got ${cache.toLocaleString()}; try ${Math.ceil(cache / 256) * 256}).`
  }
  return null
}

export interface LoadOptionsInput {
  settings: Record<string, unknown>
  draftSettings?: Record<string, unknown>
}

export interface LoadEvent {
  model_type?: string
  module?: number
  modules?: number
  status?: string
}

const DRAFT_PREFIX = 'draft_model.'

export function effectiveLoadOptions(
  { settings, draftSettings }: LoadOptionsInput,
  edits: Record<string, unknown | undefined>,
): Record<string, unknown> {
  const out: Record<string, unknown> = { ...settings }
  const inheritedDraft =
    draftSettings ??
    (settings.draft_model && typeof settings.draft_model === 'object' && !Array.isArray(settings.draft_model)
      ? (settings.draft_model as Record<string, unknown>)
      : {})
  const draft: Record<string, unknown> = { ...inheritedDraft }
  delete out.draft_model
  for (const [key, value] of Object.entries(edits)) {
    if (key.startsWith(DRAFT_PREFIX)) {
      const draftKey = key.slice(DRAFT_PREFIX.length)
      if (value === undefined) delete draft[draftKey]
      else draft[draftKey] = value
    } else if (value === undefined) {
      delete out[key]
    } else {
      out[key] = value
    }
  }
  if (Object.keys(draft).length > 0) out.draft_model = draft
  return out
}

export function buildLoadBody(modelName: string, options: Record<string, unknown>): Record<string, unknown> {
  return { inherit_defaults: false, ...options, model_name: modelName }
}

export function parseLoadEvent(data: string): LoadEvent {
  const event = JSON.parse(data) as { error?: { message?: string } | string; [k: string]: unknown }
  if (event.error) {
    throw new Error(typeof event.error === 'string' ? event.error : (event.error.message ?? JSON.stringify(event.error)))
  }
  return {
    model_type: typeof event.model_type === 'string' ? event.model_type : undefined,
    module: typeof event.module === 'number' ? event.module : undefined,
    modules: typeof event.modules === 'number' ? event.modules : undefined,
    status: typeof event.status === 'string' ? event.status : undefined,
  }
}
