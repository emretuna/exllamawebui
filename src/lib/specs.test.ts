import { describe, expect, it } from 'vitest'
import {
  architectureFromConfig, contextFitForBytes, fitDetailsForBytes, fitForModel, fitForModelBytes, formatGiB, GIB, knownVramGbForGpu, kvBytesPerToken, machineSpecsFromRuntime, memoryBudget, sortRecommended,
} from './specs'
import type { KvShape } from './specs'

describe('knownVramGbForGpu', () => {
  it('maps known GPUs (specific before generic)', () => {
    expect(knownVramGbForGpu('NVIDIA GeForce RTX 5080')).toBe(16)
    expect(knownVramGbForGpu('NVIDIA GeForce RTX 4090')).toBe(24)
    expect(knownVramGbForGpu('NVIDIA GeForce RTX 3080 Ti')).toBe(12)
    expect(knownVramGbForGpu('AMD Radeon RX 7900 XTX')).toBe(24)
    expect(knownVramGbForGpu('AMD Radeon RX 7900 XT')).toBe(20)
  })
  it('returns null for unknown or missing names', () => {
    expect(knownVramGbForGpu('SwiftShader Device')).toBeNull()
    expect(knownVramGbForGpu(null)).toBeNull()
    expect(knownVramGbForGpu('')).toBeNull()
  })
})

describe('memoryBudget + fit', () => {
  it('16 GiB GPU budget: 0.92 headroom - 512 MiB, weights at 1.05x', () => {
    const b = memoryBudget(16 * GIB, null)
    // usable = 16*0.92 GiB - 0.5 GiB = 14.22 GiB; file fits if size*1.05 <= that (~13.5 GiB)
    expect(b.gpuUsableBytes).toBe(Math.floor(16 * GIB * 0.92) - 512 * 1024 ** 2)
    expect(fitForModel(13e9, 16)).toBe('fits')
    expect(fitForModel(15e9, 16)).toBe('too-big')
    expect(fitForModel(60e9, 16)).toBe('too-big')
  })
  it('RAM reserve: 64 GiB RAM contributes 48 GiB to offload budget', () => {
    const b = memoryBudget(16 * GIB, 64 * GIB)
    expect(b.totalUsableBytes).toBe(b.gpuUsableBytes! + 48 * GIB)
    expect(fitForModelBytes(30e9, b)).toBe('offload')
    expect(fitForModelBytes(100e9, b)).toBe('too-big')
  })
  it('is unknown when size or budget is missing', () => {
    expect(fitForModel(null, 16)).toBe('unknown')
    expect(fitForModel(undefined, 16)).toBe('unknown')
    expect(fitForModel(10e9, null)).toBe('unknown')
    expect(fitForModelBytes(10e9, memoryBudget(null, null))).toBe('unknown')
  })
  it('formatGiB rounds marketed sizes', () => {
    expect(formatGiB(16303 * 1048576)).toBe('16')
    expect(formatGiB(66206679040)).toBe('62')
    expect(formatGiB(1.5 * GIB)).toBe('1.5')
  })
})

describe('fitDetailsForBytes', () => {
  it('reports the offload spill and the over-budget bytes', () => {
    const b = memoryBudget(16 * GIB, 64 * GIB)
    const fits = fitDetailsForBytes(10e9, b)
    expect(fits).toMatchObject({ fit: 'fits', offloadBytes: 0, overBytes: 0 })
    expect(fits.residentBytes).toBeCloseTo(10.5e9)
    const offload = fitDetailsForBytes(30e9, b)
    expect(offload.fit).toBe('offload')
    expect(offload.offloadBytes).toBeCloseTo(31.5e9 - b.gpuUsableBytes!)
    expect(offload.overBytes).toBe(0)
    const tooBig = fitDetailsForBytes(100e9, b)
    expect(tooBig.fit).toBe('too-big')
    expect(tooBig.overBytes).toBeCloseTo(105e9 - b.totalUsableBytes!)
    expect(fitDetailsForBytes(null, b)).toEqual({ fit: 'unknown', residentBytes: null, offloadBytes: null, overBytes: null })
  })
})

describe('contextFitForBytes', () => {
  const budget = memoryBudget(16 * GIB, 64 * GIB)
  const gpu = budget.gpuUsableBytes! * 0.9
  const shape: KvShape = { layers: 32, kvHeads: 8, headDim: 128 }

  it('small model with a short context is optimal', () => {
    const d = contextFitForBytes({ weightsBytes: 4e9, budget, shape, contextLength: 8192 })
    expect(d.fit).toBe('performance_optimal')
    expect(d.offloadBytes).toBe(0)
    expect(d.kvCacheBytes).toBe(kvBytesPerToken(32, 8, 128, undefined)! * 8192)
    expect(d.sources).toEqual({ weights: 'measured', kvCache: 'estimated', activation: 'estimated' })
  })

  it('weights fitting VRAM is not enough: a long context spills to CPU', () => {
    const d = contextFitForBytes({ weightsBytes: 10e9, budget, shape, contextLength: 32768 })
    expect(d.weightsBytes! < gpu).toBe(true)
    expect(d.fit).toBe('context_fit')
    expect(d.offloadBytes!).toBeGreaterThan(0)
  })

  it('a context bigger than GPU+RAM is only a weights fit', () => {
    expect(contextFitForBytes({ weightsBytes: 10e9, budget, shape, contextLength: 524288 }).fit).toBe('weights_fit')
  })

  it('quantized KV caches shrink proportionally: Q4 < Q8 < FP16', () => {
    const base = { weightsBytes: 10e9, budget, shape, contextLength: 32768 }
    const fp16 = contextFitForBytes(base).kvCacheBytes!
    const q8 = contextFitForBytes({ ...base, cacheMode: 'Q8' }).kvCacheBytes!
    const q4 = contextFitForBytes({ ...base, cacheMode: 'Q4' }).kvCacheBytes!
    expect(q8).toBe(fp16 / 2)
    expect(q4).toBe(fp16 / 4)
    expect(contextFitForBytes({ ...base, cacheMode: 'Q4' }).fit).toBe('performance_optimal')
  })

  it('concurrent sequences multiply the KV cache but not the weights', () => {
    const one = contextFitForBytes({ weightsBytes: 10e9, budget, shape, contextLength: 16384 })
    const four = contextFitForBytes({ weightsBytes: 10e9, budget, shape, contextLength: 16384, sequences: 4 })
    expect(four.kvCacheBytes).toBe(one.kvCacheBytes! * 4)
    expect(four.weightsBytes).toBe(one.weightsBytes)
    expect(four.activationBytes).toBe(one.activationBytes! * 4)
  })

  it('missing architecture metadata never claims a context fit', () => {
    const d = contextFitForBytes({ weightsBytes: 4e9, budget, contextLength: 8192 })
    expect(d.kvCacheBytes).toBeNull()
    expect(d.fit).toBe('weights_fit')
    expect(d.sources.kvCache).toBe('unavailable')
  })

  it('insufficient when the weights alone cannot fit GPU + RAM', () => {
    expect(contextFitForBytes({ weightsBytes: 200e9, budget, shape, contextLength: 8192 }).fit).toBe('insufficient')
  })

  it('unknown without a weight size or any memory information', () => {
    expect(contextFitForBytes({ weightsBytes: null, budget, shape, contextLength: 8192 }).fit).toBe('unknown')
    expect(contextFitForBytes({ weightsBytes: 10e9, budget: memoryBudget(null, null), shape, contextLength: 8192 }).fit).toBe('unknown')
  })

  it('a tighter safety margin can push an optimal fit into offload', () => {
    const base = { weightsBytes: 11e9, budget, shape, contextLength: 8192 }
    expect(contextFitForBytes({ ...base, safetyMargin: 1 }).fit).toBe('performance_optimal')
    expect(contextFitForBytes({ ...base, safetyMargin: 0.5 }).fit).toBe('context_fit')
  })

  it('boundary: one byte under the GPU budget is optimal, one byte over offloads', () => {
    const kv = kvBytesPerToken(32, 8, 128, undefined)! * 1024
    const exactWeights = (gpu - kv) / 1.05 // WEIGHT_OVERHEAD
    const common = { budget, shape, contextLength: 1024, activationBytesPerSequence: 0, safetyMargin: 0.9 }
    expect(contextFitForBytes({ ...common, weightsBytes: exactWeights - 1 }).fit).toBe('performance_optimal')
    expect(contextFitForBytes({ ...common, weightsBytes: exactWeights + 1 }).fit).toBe('context_fit')
  })
})

describe('architectureFromConfig', () => {
  it('reads layers, KV heads, head dim, context and dtype', () => {
    expect(
      architectureFromConfig({
        num_hidden_layers: 32,
        num_attention_heads: 32,
        num_key_value_heads: 8,
        hidden_size: 4096,
        max_position_embeddings: 32768,
        torch_dtype: 'bfloat16',
      }),
    ).toEqual({ shape: { layers: 32, kvHeads: 8, headDim: 128 }, contextLength: 32768, dtype: 'bfloat16' })
  })
  it('falls back to attention heads and an explicit head_dim', () => {
    expect(architectureFromConfig({ n_layer: 24, n_head: 16, head_dim: 64, n_ctx: 4096, dtype: 'float16' })).toEqual({
      shape: { layers: 24, kvHeads: 16, headDim: 64 },
      contextLength: 4096,
      dtype: 'float16',
    })
  })
  it('reads the language model under text_config for multimodal configs', () => {
    const arch = architectureFromConfig({
      text_config: { num_hidden_layers: 28, num_attention_heads: 16, num_key_value_heads: 4, head_dim: 128 },
      max_position_embeddings: 8192,
      torch_dtype: 'float32',
    })
    expect(arch.shape).toEqual({ layers: 28, kvHeads: 4, headDim: 128 })
    expect(arch.contextLength).toBe(8192)
    expect(arch.dtype).toBe('float32')
  })
  it('handles missing or invalid metadata gracefully', () => {
    expect(architectureFromConfig(null)).toEqual({ shape: null, contextLength: null, dtype: null })
    expect(architectureFromConfig({ num_hidden_layers: 0, num_attention_heads: 'x' })).toEqual({
      shape: null,
      contextLength: null,
      dtype: null,
    })
    expect(architectureFromConfig({ hidden_size: 4096, num_attention_heads: 32 }).shape).toBeNull()
  })
})

describe('sortRecommended', () => {
  const gb = 1e9
  const m = (id: string, downloadsAllTime: number, extra: Partial<{ downloads: number; likes: number }> = {}) => ({
    id,
    downloadsAllTime,
    downloads: extra.downloads ?? null,
    likes: extra.likes ?? null,
  })
  it('only fitting models remain: GPU fits, then offload, then still-loading; too-big and failed-size drop out', () => {
    const models = [
      m('huge-popular', 1_000_000),
      m('fits-less-popular', 100),
      m('offload-mid', 5000),
      m('unknown-popular', 999_999),
      m('failed-size', 888_888),
    ]
    const sizes = {
      'huge-popular': 100 * gb,
      'fits-less-popular': 10 * gb,
      'offload-mid': 30 * gb,
      'failed-size': null,
      // unknown-popular: no size entry (still loading)
    }
    const out = sortRecommended(models, sizes, memoryBudget(16 * GIB, 64 * GIB)).map((x) => x.id)
    expect(out).toEqual(['fits-less-popular', 'offload-mid', 'unknown-popular'])
  })
  it('without memory knowledge it is pure all-time popularity', () => {
    const out = sortRecommended([m('a', 10), m('b', 500), m('c', 50)], {}, memoryBudget(null, null)).map((x) => x.id)
    expect(out).toEqual(['b', 'c', 'a'])
  })
})

describe('kvBytesPerToken', () => {
  it('computes FP16 and quantized cache costs', () => {
    // Qwen4-35B-A3B shape: 40 layers, 2 KV heads, head_dim 256
    expect(kvBytesPerToken(40, 2, 256, 'FP16')).toBe(81920)
    expect(kvBytesPerToken(40, 2, 256, undefined)).toBe(81920)
    expect(kvBytesPerToken(40, 2, 256, 'Q8')).toBe(40960)
    expect(kvBytesPerToken(40, 2, 256, '8,4')).toBe(30720)
  })
  it('rejects invalid shapes', () => {
    expect(kvBytesPerToken(0, 2, 256, 'FP16')).toBeNull()
    expect(kvBytesPerToken(40, 0, 256, 'FP16')).toBeNull()
  })
})

describe('machineSpecsFromRuntime', () => {
  it('trims strings and keeps valid numbers', () => {
    expect(
      machineSpecsFromRuntime({
        gpuName: '  NVIDIA GeForce RTX 5080 ',
        vramBytes: 17094934528,
        cpuName: 'AMD Ryzen 7 9800X3D 8-Core Processor',
        ramBytes: 66206679040,
        cores: 16,
      }),
    ).toEqual({
      gpuName: 'NVIDIA GeForce RTX 5080',
      vramBytes: 17094934528,
      cpuName: 'AMD Ryzen 7 9800X3D 8-Core Processor',
      ramBytes: 66206679040,
      cores: 16,
    })
  })
  it('drops missing/invalid fields to null', () => {
    const empty = { gpuName: null, vramBytes: null, cpuName: null, ramBytes: null, cores: null }
    expect(machineSpecsFromRuntime(undefined)).toEqual(empty)
    expect(machineSpecsFromRuntime({ gpuName: ' ', vramBytes: -1, cores: Number.NaN })).toEqual(empty)
  })
})
