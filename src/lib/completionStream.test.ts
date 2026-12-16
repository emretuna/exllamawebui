import { describe, expect, it } from 'vitest'
import { applyGenerated, emptyCompletionAcc, reduceCompletionChunk, usageFromTimings } from '@/lib/completionStream'
import { buildLoadBody, effectiveLoadOptions, parseLoadEvent } from '@/lib/loadOptions'

describe('reduceCompletionChunk', () => {
  it('appends stop_str only on stop_token eos', () => {
    let acc = emptyCompletionAcc()
    acc = reduceCompletionChunk(acc, { choices: [{ text: 'hi', eos_reason: 'length' }] })
    expect(acc.inserted).toBe('hi')
    acc = reduceCompletionChunk(acc, { choices: [{ text: '', eos_reason: 'stop_token', stop_str: '!' }] })
    expect(acc.inserted).toBe('hi!')
  })

  it('throws on chunk.error', () => {
    expect(() => reduceCompletionChunk(emptyCompletionAcc(), { error: { message: 'bad' } })).toThrow('bad')
  })
})

describe('applyGenerated', () => {
  it('replaces the selection and lands the caret after the insert', () => {
    const r = applyGenerated('hello world', 6, 11, 'there')
    expect(r.text).toBe('hello there')
    expect(r.cursor).toBe(11)
  })
})

describe('usageFromTimings', () => {
  it('maps the five fields', () => {
    expect(
      usageFromTimings({ predicted_n: 10, predicted_per_second: 20, prompt_n: 5, cache_n: 2, prompt_per_second: 50 }),
    ).toEqual({
      completion_tokens: 10,
      completion_tokens_per_sec: 20,
      prompt_tokens: 7,
      prompt_tokens_details: { cached_tokens: 2 },
      prompt_tokens_per_sec: 50,
    })
    expect(usageFromTimings(null)).toBeNull()
  })
})

describe('loadOptions', () => {
  it('drops cleared keys and nests draft edits', () => {
    const out = effectiveLoadOptions(
      { settings: { n_ctx: 8192, cache_mode: 'f16' } },
      { n_ctx: undefined, 'draft_model.draft_model_name': 'draft.gguf' },
    )
    expect(out).not.toHaveProperty('n_ctx')
    expect(out.cache_mode).toBe('f16')
    expect(out.draft_model).toEqual({ draft_model_name: 'draft.gguf' })
  })

  it('buildLoadBody sends inherit_defaults false without the cleared key', () => {
    const options = effectiveLoadOptions({ settings: { n_ctx: 8192 } }, { n_ctx: undefined })
    const body = buildLoadBody('model.gguf', options)
    expect(body.inherit_defaults).toBe(false)
    expect(body).not.toHaveProperty('n_ctx')
    expect(body.model_name).toBe('model.gguf')
  })

  it('parses progress events and throws on error events', () => {
    expect(parseLoadEvent('{"model_type":"exl3","module":2,"modules":4,"status":"processing"}')).toEqual({
      model_type: 'exl3',
      module: 2,
      modules: 4,
      status: 'processing',
    })
    expect(() => parseLoadEvent('{"error":{"message":"no such model"}}')).toThrow('no such model')
  })
})
