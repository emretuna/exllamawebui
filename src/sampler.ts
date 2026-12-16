import type { SamplerParamDef, SamplersSchema } from './api/types'
import schema from './samplers.json'

export const samplersSchema = schema as unknown as SamplersSchema

export type SamplerValues = Record<string, unknown>

export interface SamplerOverrideEntry {
  override: unknown
  force?: boolean
}

// Unset (undefined/empty) controls are omitted; server defaults apply.
export function samplerParams(values: SamplerValues): Record<string, unknown> {
  const out: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(values)) {
    if (v !== undefined && v !== '') out[k] = v
  }
  return out
}

export function parseJsonControl(key: string, raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown
  } catch (e) {
    throw new Error(`Sampler "${key}": invalid JSON (${e instanceof Error ? e.message : e})`)
  }
}

export type ParseSamplerResult = { ok: true; value: unknown } | { ok: false; error: string }

function unescapeLine(s: string): string {
  // Process escapes left-to-right so \\n stays a literal backslash + n.
  let out = ''
  for (let i = 0; i < s.length; i++) {
    const c = s[i]
    if (c === '\\' && i + 1 < s.length) {
      const n = s[i + 1]
      if (n === 'n') { out += '\n'; i++; continue }
      if (n === 't') { out += '\t'; i++; continue }
      if (n === '\\') { out += '\\'; i++; continue }
    }
    out += c
  }
  return out
}

export function parseSamplerText(param: SamplerParamDef, raw: string): ParseSamplerResult {
  switch (param.type) {
    case 'lines':
      return { ok: true, value: raw.split('\n').filter((l) => l.length > 0).map(unescapeLine) }
    case 'ints': {
      const parts = raw.split(/[\s,]+/).filter((s) => s.length > 0)
      const nums: number[] = []
      for (const part of parts) {
        const n = Number(part)
        if (Number.isNaN(n)) return { ok: false, error: 'Integers only' }
        nums.push(n)
      }
      return { ok: true, value: nums }
    }
    case 'json':
      try {
        return { ok: true, value: JSON.parse(raw) as unknown }
      } catch (e) {
        return { ok: false, error: `Invalid JSON: ${e instanceof Error ? e.message : String(e)}` }
      }
    case 'int': {
      const n = parseInt(raw, 10)
      if (Number.isNaN(n)) return { ok: false, error: 'Integer required' }
      return { ok: true, value: n }
    }
    case 'float': {
      const n = parseFloat(raw)
      if (Number.isNaN(n)) return { ok: false, error: 'Number required' }
      return { ok: true, value: n }
    }
    default:
      return { ok: true, value: raw }
  }
}

export function effectiveDefault(param: SamplerParamDef, overrides?: Record<string, SamplerOverrideEntry> | null): unknown {
  const entry = overrides?.[param.key]
  if (entry && 'override' in entry) return entry.override
  return param.raw_default ?? param.default
}

export function isForced(param: SamplerParamDef, overrides?: Record<string, SamplerOverrideEntry> | null): boolean {
  return overrides?.[param.key]?.force === true
}
