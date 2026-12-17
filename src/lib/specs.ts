// Hardware specs for model recommendations. Primary source is the installer's
// snapshot of the serving machine (runtime-config.js); fallback is the browser's
// WebGPU adapter name mapped through a known-VRAM table.

export const GIB = 1024 ** 3
// Memory-budget margins, adapted from oMLX's hardware-aware recommender
// (jundot/omlx `model_recommender.py`): balanced headroom 0.92 of the ceiling,
// minus a fixed runtime overhead; weights cost file_bytes * 1.05 resident.
const GPU_HEADROOM = 0.92
const RUNTIME_OVERHEAD_BYTES = 512 * 1024 ** 2
export const WEIGHT_OVERHEAD = 1.05
// RAM kept back for OS/other apps when offloading weights to CPU: oMLX-style
// tier reserve clamped between 4 and 16 GiB.
const RAM_RESERVE_FRACTION = 0.25
const RAM_RESERVE_MIN_BYTES = 4 * GIB
const RAM_RESERVE_MAX_BYTES = 16 * GIB

/** KV cache bytes per token for a model shape + cache mode (FP16 default, "k,v" bits pair, or Q8/Q6/Q4). */
export function kvBytesPerToken(
  layers: number,
  kvHeads: number,
  headDim: number,
  cacheMode: unknown,
): number | null {
  if (!(layers > 0) || !(kvHeads > 0) || !(headDim > 0)) return null
  let kBits = 16
  let vBits = 16
  if (typeof cacheMode === 'string') {
    const pair = /^(\d+),(\d+)$/.exec(cacheMode.trim())
    if (pair) {
      kBits = Number(pair[1])
      vBits = Number(pair[2])
    } else if (cacheMode === 'Q8') {
      kBits = 8
      vBits = 8
    } else if (cacheMode === 'Q6') {
      kBits = 6
      vBits = 6
    } else if (cacheMode === 'Q4') {
      kBits = 4
      vBits = 4
    }
  }
  return (layers * kvHeads * headDim * (kBits + vBits)) / 8
}

export interface MemoryBudget {
  /** Bytes usable for weights on the GPU (null when VRAM unknown). */
  gpuUsableBytes: number | null
  /** GPU + CPU-offload RAM bytes usable for weights (null when neither is known). */
  totalUsableBytes: number | null
}

export function memoryBudget(vramBytes: number | null, ramBytes: number | null): MemoryBudget {
  const gpuUsableBytes =
    vramBytes !== null && vramBytes > 0 ? Math.max(0, Math.floor(vramBytes * GPU_HEADROOM) - RUNTIME_OVERHEAD_BYTES) : null
  const ramUsableBytes =
    ramBytes !== null && ramBytes > 0
      ? Math.max(0, ramBytes - Math.min(RAM_RESERVE_MAX_BYTES, Math.max(RAM_RESERVE_MIN_BYTES, ramBytes * RAM_RESERVE_FRACTION)))
      : null
  const totalUsableBytes =
    gpuUsableBytes === null && ramUsableBytes === null ? null : (gpuUsableBytes ?? 0) + (ramUsableBytes ?? 0)
  return { gpuUsableBytes, totalUsableBytes }
}

/** GiB with marketing rounding: 16303 MiB -> "16", 1.5 GiB -> "1.5", 61.7 GiB -> "62". */
export function formatGiB(bytes: number): string {
  const v = bytes / GIB
  return v >= 10 ? String(Math.round(v)) : v.toFixed(1).replace(/\.0$/, '')
}

// Ordered: more specific names first (e.g. "3080 ti" before "3080", "7900 xtx" before "7900 xt").
const VRAM_TABLE: [string, number][] = [
  ['rtx 5090', 32],
  ['rtx 5080', 16],
  ['rtx 5070 ti', 16],
  ['rtx 5070', 12],
  ['rtx 4090', 24],
  ['rtx 4080', 16],
  ['rtx 4070 ti', 12],
  ['rtx 4070', 12],
  ['rtx 4060', 8],
  ['rtx 3090', 24],
  ['rtx 3080 ti', 12],
  ['rtx 3080', 10],
  ['rtx 3070', 8],
  ['rtx 3060', 12],
  ['rx 7900 xtx', 24],
  ['rx 7900 xt', 20],
  ['rx 9070 xt', 16],
  ['rx 9070', 16],
  ['rx 7800 xt', 16],
  ['rx 7700 xt', 12],
  ['a6000', 48],
  ['h100', 80],
]

export function knownVramGbForGpu(gpuName: string | null): number | null {
  if (!gpuName) return null
  const lower = gpuName.toLowerCase()
  for (const [needle, gb] of VRAM_TABLE) {
    if (lower.includes(needle)) return gb
  }
  return null
}

export type ModelFit = 'fits' | 'offload' | 'too-big' | 'unknown'

export function fitForModel(sizeBytes: number | null | undefined, vramGb: number | null): ModelFit {
  return fitForModelBytes(sizeBytes, memoryBudget(vramGb !== null && vramGb > 0 ? vramGb * GIB : null, null))
}

export function fitForModelBytes(
  sizeBytes: number | null | undefined,
  budget: MemoryBudget,
): ModelFit {
  return fitDetailsForBytes(sizeBytes, budget).fit
}

export interface FitDetails {
  fit: ModelFit
  /** Weight bytes after the resident overhead; null when the size is unknown. */
  residentBytes: number | null
  /** Bytes that spill to system RAM for CPU offload (0 when it fits the GPU); null when unknown. */
  offloadBytes: number | null
  /** Bytes over the GPU + RAM budget (0 when it fits somewhere); null when unknown. */
  overBytes: number | null
}

/**
 * Fit plus the numbers behind it: how much weight memory is resident, how much spills to
 * RAM for CPU offload, or how far over the GPU + RAM budget it is.
 */
export function fitDetailsForBytes(
  sizeBytes: number | null | undefined,
  budget: MemoryBudget,
): FitDetails {
  if (sizeBytes === null || sizeBytes === undefined || budget.totalUsableBytes === null) {
    return { fit: 'unknown', residentBytes: null, offloadBytes: null, overBytes: null }
  }
  const residentBytes = sizeBytes * WEIGHT_OVERHEAD
  if (budget.gpuUsableBytes !== null && residentBytes <= budget.gpuUsableBytes) {
    return { fit: 'fits', residentBytes, offloadBytes: 0, overBytes: 0 }
  }
  if (residentBytes <= budget.totalUsableBytes) {
    return { fit: 'offload', residentBytes, offloadBytes: residentBytes - (budget.gpuUsableBytes ?? 0), overBytes: 0 }
  }
  return { fit: 'too-big', residentBytes, offloadBytes: null, overBytes: residentBytes - budget.totalUsableBytes }
}

import { isRecord } from './utils'

/** Architecture shape needed to size the KV cache. */
export interface KvShape {
  layers: number
  kvHeads: number
  headDim: number
}

/** Context-aware memory classes, best first. None of them guarantees a configuration will load. */
export type MemoryFitClass = 'performance_optimal' | 'context_fit' | 'weights_fit' | 'insufficient' | 'unknown'

export interface ContextFitInput {
  /** Model weight file bytes (measured from the repo tree); null/undefined when unknown. */
  weightsBytes: number | null | undefined
  budget: MemoryBudget
  /** Layers/KV heads/head dim from the model config; null/undefined when metadata is missing. */
  shape?: KvShape | null
  /** Requested context length in tokens (max_seq_len). */
  contextLength?: number
  /** Concurrent sequences: each owns a KV cache, the weights are shared. */
  sequences?: number
  /** KV cache precision: FP16 default, Q8/Q6/Q4, or a "k,v" bit pair. */
  cacheMode?: unknown
  /** Extra headroom on top of the budget (0.9 = require 10% free). Defaults to 0.9. */
  safetyMargin?: number
  /** Estimated activation bytes per sequence; defaults to a small fraction of the weights. */
  activationBytesPerSequence?: number
}

export interface ContextFitDetails {
  fit: MemoryFitClass
  /** Resident weight bytes (file size × WEIGHT_OVERHEAD, counted once for all sequences); null when unknown. */
  weightsBytes: number | null
  /** KV cache bytes for contextLength × sequences; null when the shape or context is missing. */
  kvCacheBytes: number | null
  /** Estimated activation bytes for all sequences; null when weights are unknown. */
  activationBytes: number | null
  /** Total required bytes (weights + KV + activations); null when weights are unknown. */
  requiredBytes: number | null
  /** Bytes that cannot stay on the GPU; null when VRAM is unknown. */
  offloadBytes: number | null
  /** GPU bytes available after the safety margin; null when VRAM is unknown. */
  gpuAvailableBytes: number | null
  /** GPU + CPU bytes available after the safety margin; null when nothing is known. */
  totalAvailableBytes: number | null
  /** Where each number comes from; only the weight file size is measured. */
  sources: { weights: 'measured'; kvCache: 'estimated' | 'unavailable'; activation: 'estimated' }
}

const DEFAULT_SAFETY_MARGIN = 0.9
const ACTIVATION_WEIGHT_FRACTION = 0.03
const ACTIVATION_MIN_PER_SEQ_BYTES = 256 * 1024 ** 2

function validShape(shape: KvShape | null | undefined): shape is KvShape {
  return !!shape && shape.layers > 0 && shape.kvHeads > 0 && shape.headDim > 0
}

/**
 * Context-aware fit: weights (shared by sequences, counted once) + KV cache
 * (per sequence) + estimated activations, checked against the GPU and GPU+RAM
 * budgets with an extra safety margin. Everything except the weight file size
 * is an estimate, so a positive class is a hint, never a guarantee it loads.
 */
export function contextFitForBytes(input: ContextFitInput): ContextFitDetails {
  const margin =
    typeof input.safetyMargin === 'number' && Number.isFinite(input.safetyMargin)
      ? Math.min(1, Math.max(0, input.safetyMargin))
      : DEFAULT_SAFETY_MARGIN
  const gpuAvailableBytes = input.budget.gpuUsableBytes === null ? null : input.budget.gpuUsableBytes * margin
  const totalAvailableBytes = input.budget.totalUsableBytes === null ? null : input.budget.totalUsableBytes * margin
  const weightsBytes =
    typeof input.weightsBytes === 'number' && input.weightsBytes > 0 ? input.weightsBytes * WEIGHT_OVERHEAD : null
  const sequences = Math.max(1, Math.floor(input.sequences ?? 1))
  const contextLength = input.contextLength ?? 0

  const kvPerToken = validShape(input.shape)
    ? kvBytesPerToken(input.shape.layers, input.shape.kvHeads, input.shape.headDim, input.cacheMode)
    : null
  const kvCacheBytes = kvPerToken !== null && contextLength > 0 ? kvPerToken * contextLength * sequences : null
  const activationBytes =
    weightsBytes === null
      ? null
      : (input.activationBytesPerSequence ??
          Math.max(ACTIVATION_MIN_PER_SEQ_BYTES, weightsBytes * ACTIVATION_WEIGHT_FRACTION)) * sequences
  const sources = {
    weights: 'measured' as const,
    kvCache: kvCacheBytes === null ? ('unavailable' as const) : ('estimated' as const),
    activation: 'estimated' as const,
  }

  if (weightsBytes === null || totalAvailableBytes === null) {
    return {
      fit: 'unknown', weightsBytes, kvCacheBytes, activationBytes, requiredBytes: null, offloadBytes: null,
      gpuAvailableBytes, totalAvailableBytes, sources,
    }
  }

  const requiredBytes = weightsBytes + (kvCacheBytes ?? 0) + (activationBytes ?? 0)
  const offloadBytes = gpuAvailableBytes === null ? null : Math.max(0, requiredBytes - gpuAvailableBytes)
  const fit: MemoryFitClass =
    weightsBytes > totalAvailableBytes
      ? 'insufficient'
      : kvCacheBytes === null || requiredBytes > totalAvailableBytes
        ? 'weights_fit'
        : gpuAvailableBytes !== null && requiredBytes <= gpuAvailableBytes
          ? 'performance_optimal'
          : 'context_fit'
  return { fit, weightsBytes, kvCacheBytes, activationBytes, requiredBytes, offloadBytes, gpuAvailableBytes, totalAvailableBytes, sources }
}

export interface ArchitectureInfo {
  shape: KvShape | null
  /** Model max context in tokens (max_position_embeddings and friends); null when missing. */
  contextLength: number | null
  /** Weight dtype from the config (e.g. bfloat16); null when missing. */
  dtype: string | null
}

function positive(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? value : null
}

/**
 * Reads layers/KV heads/head dim, max context and weight dtype from a HF config.json.
 * Multimodal configs keep the language model under text_config; missing fields stay null.
 */
export function architectureFromConfig(config: Record<string, unknown> | null | undefined): ArchitectureInfo {
  const text = config && isRecord(config.text_config) ? config.text_config : (config ?? {})
  const layers = positive(text.num_hidden_layers) ?? positive(text.n_layer) ?? positive(text.num_layers)
  const heads = positive(text.num_attention_heads) ?? positive(text.n_head)
  const kvHeads = positive(text.num_key_value_heads) ?? heads
  const hidden = positive(text.hidden_size) ?? positive(text.n_embd)
  const headDim = positive(text.head_dim) ?? (heads !== null && hidden !== null ? hidden / heads : null)
  const shape = layers !== null && kvHeads !== null && headDim !== null ? { layers, kvHeads, headDim } : null
  const contextLength =
    positive(text.max_position_embeddings) ??
    positive(text.max_seq_len) ??
    positive(text.seq_length) ??
    positive(text.n_ctx) ??
    positive(config?.max_position_embeddings) ??
    positive(config?.max_seq_len)
  const rawDtype = text.torch_dtype ?? text.dtype ?? config?.torch_dtype ?? config?.dtype
  return { shape, contextLength, dtype: typeof rawDtype === 'string' ? rawDtype : null }
}

export interface RankableModel {
  id: string
  downloads: number | null
  downloadsAllTime: number | null
  likes: number | null
}

const FIT_RANK: Record<ModelFit, number> = { fits: 0, offload: 1, unknown: 2, 'too-big': 3 }

/**
 * Recommended list: only models that fit this PC (GPU fits first, then CPU-offload fits;
 * sizes still loading stay visible until known, failed-size and too-big rows drop out),
 * most downloaded (all-time, then 30-day) within each tier. Without any memory known, pure popularity.
 */
export function sortRecommended<T extends RankableModel>(
  models: readonly T[],
  sizes: Record<string, number | null | undefined>,
  budget: MemoryBudget,
): T[] {
  const filtered =
    budget.totalUsableBytes === null
      ? models
      : models.filter((m) => {
          const size = sizes[m.id]
          if (size === undefined) return true // still loading: stays until known
          const fit = fitForModelBytes(size, budget)
          return fit === 'fits' || fit === 'offload'
        })
  return [...filtered].sort((a, b) => {
    const tier = FIT_RANK[fitForModelBytes(sizes[a.id], budget)] - FIT_RANK[fitForModelBytes(sizes[b.id], budget)]
    if (tier !== 0) return tier
    const allTime = (b.downloadsAllTime ?? 0) - (a.downloadsAllTime ?? 0)
    if (allTime !== 0) return allTime
    const recent = (b.downloads ?? 0) - (a.downloads ?? 0)
    if (recent !== 0) return recent
    return (b.likes ?? 0) - (a.likes ?? 0)
  })
}

/** Specs the installer detected on the serving machine (written into runtime-config.js). */
export interface RuntimeSpecs {
  gpuName?: string
  vramBytes?: number
  cpuName?: string
  ramBytes?: number
  cores?: number
}

export interface MachineSpecs {
  gpuName: string | null
  vramBytes: number | null
  cpuName: string | null
  ramBytes: number | null
  cores: number | null
}

function cleanStr(v: unknown): string | null {
  return typeof v === 'string' && v.trim().length > 0 ? v.trim() : null
}

function cleanNum(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null
}

export function machineSpecsFromRuntime(specs: RuntimeSpecs | undefined): MachineSpecs {
  return {
    gpuName: cleanStr(specs?.gpuName),
    vramBytes: cleanNum(specs?.vramBytes),
    cpuName: cleanStr(specs?.cpuName),
    ramBytes: cleanNum(specs?.ramBytes),
    cores: cleanNum(specs?.cores),
  }
}

interface GpuInfoLike {
  architecture?: string
  device?: string
  vendor?: string
  description?: string
}

interface GpuAdapterLike {
  info?: GpuInfoLike
}

interface NavigatorGpuLike {
  requestAdapter?: () => Promise<GpuAdapterLike | null>
}

function cleanRendererName(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null
  // ANGLE (NVIDIA, NVIDIA GeForce RTX 5080 (0x00002C02) Direct3D11 vs_5_0 ps_5_0, D3D11)
  const angle = trimmed.match(/^ANGLE\s*\((?:[^,]+,\s*)?(.+)\)\s*$/)
  const deviceSegment = angle ? (angle[1].split(',')[0] ?? '') : trimmed
  const cleaned = deviceSegment
    .replace(/\s*\(0x[0-9a-fA-F]+\)\s*.*$/, '')
    .replace(/\s*\/.*$/, '')
    .trim()
  return cleaned.length > 0 ? cleaned : null
}

function detectGpuNameWebGl(): string | null {
  try {
    const canvas = document.createElement('canvas')
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null
    if (!gl) return null
    const ext = gl.getExtension('WEBGL_debug_renderer_info')
    const raw = String(
      ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
    )
    return cleanRendererName(raw)
  } catch {
    return null
  }
}

/** Best-effort GPU marketing name; null when no usable name can be detected. */
export async function detectGpuName(): Promise<string | null> {
  const fromWebGl = detectGpuNameWebGl()
  if (fromWebGl) return fromWebGl

  // Fall back to WebGPU (Chrome/Edge). Only trust a real device/description
  // string — vendor + architecture alone yields junk like "nvidia blackwell".
  // Feature-detected capability sniffing: WebGPU types aren't in this TS lib.
  const nav = navigator as unknown as { gpu?: NavigatorGpuLike }
  const gpu = nav.gpu
  if (!gpu?.requestAdapter) return null
  try {
    const adapter = await gpu.requestAdapter()
    const info = adapter?.info
    if (!info) return null
    const name = info.description?.trim() || info.device?.trim() || ''
    return name.length > 0 ? name : null
  } catch {
    return null
  }
}
