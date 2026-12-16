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
  if (sizeBytes === null || sizeBytes === undefined || budget.totalUsableBytes === null) return 'unknown'
  const resident = sizeBytes * WEIGHT_OVERHEAD
  if (budget.gpuUsableBytes !== null && resident <= budget.gpuUsableBytes) return 'fits'
  if (resident <= budget.totalUsableBytes) return 'offload'
  return 'too-big'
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
