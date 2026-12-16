import { describe, expect, it } from 'vitest'
import { effectiveDefault, isForced, parseSamplerText } from '@/sampler'
import type { SamplerParamDef } from '@/api/types'

const param = (type: SamplerParamDef['type']): SamplerParamDef => ({ key: 'k', label: 'K', type, default: 1 })

describe('parseSamplerText', () => {
  it('rejects invalid JSON and ints', () => {
    expect(parseSamplerText(param('json'), '{nope').ok).toBe(false)
    expect(parseSamplerText(param('ints'), '1, two').ok).toBe(false)
    expect(parseSamplerText(param('int'), 'abc').ok).toBe(false)
  })

  it('parses lines with unescaping, ints, and json', () => {
    expect(parseSamplerText(param('lines'), 'a\\nb\n\nc')).toEqual({ ok: true, value: ['a\nb', 'c'] })
    expect(parseSamplerText(param('ints'), '1, 2 3')).toEqual({ ok: true, value: [1, 2, 3] })
    expect(parseSamplerText(param('json'), '{"a":1}')).toEqual({ ok: true, value: { a: 1 } })
  })
})

describe('effectiveDefault / isForced', () => {
  it('prefers the override value and force flag', () => {
    const p: SamplerParamDef = { key: 'temperature', label: 'Temperature', type: 'float', default: 1 }
    const overrides = { temperature: { override: 0.5, force: true } }
    expect(effectiveDefault(p, overrides)).toBe(0.5)
    expect(isForced(p, overrides)).toBe(true)
    expect(effectiveDefault(p, null)).toBe(1)
  })
})
