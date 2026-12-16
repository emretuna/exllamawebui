import type { CompletionStreamChunk, CompletionTimings } from '@/api/types'

export function applyGenerated(text: string, start: number, end: number, inserted: string): { text: string; cursor: number } {
  return { text: text.slice(0, start) + inserted + text.slice(end), cursor: start + inserted.length }
}

export interface CompletionAcc {
  inserted: string
  finishReason?: string | null
  timings?: CompletionTimings | null
  promptProgress?: { processed_tokens?: number; total_tokens?: number; processed?: number; total?: number } | null
}

export function emptyCompletionAcc(): CompletionAcc {
  return { inserted: '', finishReason: null, timings: null, promptProgress: null }
}

export function reduceCompletionChunk(acc: CompletionAcc, chunk: CompletionStreamChunk): CompletionAcc {
  const err = chunk.error
  if (err) {
    throw new Error(typeof err === 'string' ? err : (err.message ?? JSON.stringify(err)))
  }
  const choice = chunk.choices?.[0]
  let inserted = acc.inserted + (choice?.text ?? '')
  if (choice?.eos_reason === 'stop_token' && typeof choice.stop_str === 'string') {
    inserted += choice.stop_str
  }
  return {
    inserted,
    finishReason: choice?.finish_reason != null ? choice.finish_reason : acc.finishReason,
    timings: chunk.timings ?? acc.timings,
    promptProgress: chunk.prompt_progress ?? acc.promptProgress,
  }
}

export interface TrimmedUsage {
  completion_tokens: number
  completion_tokens_per_sec: number
  prompt_tokens: number
  prompt_tokens_details: { cached_tokens: number }
  prompt_tokens_per_sec: number
}

export function usageFromTimings(t: CompletionTimings | null | undefined): TrimmedUsage | null {
  if (!t) return null
  const predictedN = t.predicted_n ?? 0
  const predictedPerSec = t.predicted_per_second ?? 0
  const promptN = t.prompt_n ?? 0
  const cacheN = t.cache_n ?? 0
  const promptPerSec = t.prompt_per_second ?? 0
  return {
    completion_tokens: predictedN,
    completion_tokens_per_sec: predictedPerSec,
    prompt_tokens: promptN + cacheN,
    prompt_tokens_details: { cached_tokens: cacheN },
    prompt_tokens_per_sec: promptPerSec,
  }
}
