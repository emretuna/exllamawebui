import { describe, expect, it } from 'vitest'
import {
  fitForModel, fitForModelBytes, formatGiB, GIB, knownVramGbForGpu, kvBytesPerToken, machineSpecsFromRuntime, memoryBudget, sortRecommended,
} from './specs'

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
