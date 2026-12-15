import type { SamplersSchema } from './api/types'
import schema from './samplers.json'

export const samplersSchema = schema as unknown as SamplersSchema

export type SamplerValues = Record<string, unknown>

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
