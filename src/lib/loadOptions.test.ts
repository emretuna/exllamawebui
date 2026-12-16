import { describe, expect, it } from 'vitest'
import { humanizeFieldLabel, isIncompleteModelError, validateContextSizes } from './loadOptions'

describe('isIncompleteModelError', () => {
  it('flags missing-tensor / missing-shard evidence', () => {
    expect(
      isIncompleteModelError(
        'Required tensor model.language_model.embed_tokens.weight not found in any *.safetensors file in models/Qwen4',
      ),
    ).toBe(true)
    expect(isIncompleteModelError('Missing shard file model-00002-of-00002.safetensors')).toBe(true)
    expect(isIncompleteModelError('No such file: model.safetensors')).toBe(true)
  })
  it('does not flag settings/runtime failures', () => {
    expect(isIncompleteModelError('Insufficient VRAM in split for model and cache')).toBe(false)
    expect(isIncompleteModelError('CUDA out of memory. Tried to allocate 2.00 GiB')).toBe(false)
    expect(isIncompleteModelError('Chat template "chat_template" not found in files.')).toBe(false)
    expect(isIncompleteModelError('Invalid option: cache_size must be a multiple of 256')).toBe(false)
    expect(isIncompleteModelError('Model JSON path "chat_template.json" not found.')).toBe(false)
  })
})

describe('validateContextSizes', () => {
  it('flags cache smaller than max seq len', () => {
    expect(validateContextSizes(4096, 256)).toContain('smaller than Max seq len')
    expect(validateContextSizes(16384, 4096)).toContain('smaller than Max seq len')
  })
  it('flags non-multiple of 256', () => {
    expect(validateContextSizes(4096, 5000)).toContain('multiple of 256')
  })
  it('accepts equal/valid, unset cache, and -1 max (fetch from config)', () => {
    expect(validateContextSizes(16384, 16384)).toBeNull()
    expect(validateContextSizes(16384, 32768)).toBeNull()
    expect(validateContextSizes(4096, undefined)).toBeNull()
    expect(validateContextSizes(-1, 4096)).toBeNull()
    expect(validateContextSizes(undefined, undefined)).toBeNull()
  })
})

describe('humanizeFieldLabel', () => {
  it('humanizes snake_case with acronyms', () => {
    expect(humanizeFieldLabel('max_seq_len')).toBe('Max seq len')
    expect(humanizeFieldLabel('gpu_split_auto')).toBe('GPU split auto')
    expect(humanizeFieldLabel('cpu_moe_offload_layers')).toBe('CPU MoE offload layers')
    expect(humanizeFieldLabel('draft_model_name')).toBe('Draft model name')
    expect(humanizeFieldLabel('rope_alpha')).toBe('RoPE alpha')
    expect(humanizeFieldLabel('vision')).toBe('Vision')
  })
})
