import { useState } from 'react'
import type { SamplerGroupDef, SamplerParamDef } from '../api/types'
import { parseJsonControl, samplersSchema, type SamplerValues } from '../sampler'

const SCHEMA = samplersSchema

function unescapeLine(s: string): string {
  return s.replace(/\\n/g, '\n').replace(/\\t/g, '\t').replace(/\\\\/g, '\\')
}

function visibleGroups(mode: 'chat' | 'raw', excludeKeys: string[]): SamplerGroupDef[] {
  return SCHEMA.groups
    .filter((g) => !g.mode || g.mode === mode)
    .map((g) => ({ ...g, params: g.params.filter((p) => (!p.mode || p.mode === mode) && !excludeKeys.includes(p.key)) }))
    .filter((g) => g.params.length > 0)
}

interface Props {
  mode: 'chat' | 'raw'
  values: SamplerValues
  onChange: (v: SamplerValues) => void
  excludeKeys?: string[]
  // raw string forms for lines/ints/json controls, keyed by param key
  rawText?: Record<string, string>
  onRawText?: (k: string, v: string) => void
}

export default function SamplerPanel({ mode, values, onChange, excludeKeys = [], rawText = {}, onRawText }: Props) {
  const [, force] = useState(0)
  const setValue = (key: string, val: unknown) => {
    const next = { ...values }
    if (val === undefined) delete next[key]
    else next[key] = val
    onChange(next)
    force((n) => n + 1)
  }
  const setRaw = (p: SamplerParamDef, raw: string) => {
    onRawText?.(p.key, raw)
    force((n) => n + 1)
    if (raw.trim() === '') {
      setValue(p.key, undefined)
      return
    }
    try {
      if (p.type === 'lines') setValue(p.key, raw.split('\n').filter((l) => l.length > 0).map(unescapeLine))
      else if (p.type === 'ints') {
        const nums = raw.split(/[,\s]+/).filter(Boolean).map(Number)
        if (nums.some((n) => Number.isNaN(n))) throw new Error('integers only')
        setValue(p.key, nums)
      } else if (p.type === 'json') setValue(p.key, parseJsonControl(p.key, raw))
      else if (p.type === 'int') setValue(p.key, parseInt(raw, 10))
      else if (p.type === 'float') setValue(p.key, parseFloat(raw))
      else setValue(p.key, raw)
    } catch {
      // Invalid raw text: keep it out of values until it parses (error shown by caller-free inline note)
      setValue(p.key, undefined)
    }
  }

  return (
    <div className="sampler-panel">
      {visibleGroups(mode, excludeKeys).map((g) => (
        <details key={g.name} open={g.open} className="sampler-group">
          <summary>{g.name}</summary>
          {g.params.map((p) => (
            <ParamControl key={p.key} p={p} values={values} setValue={setValue} rawText={rawText} setRaw={setRaw} />
          ))}
        </details>
      ))}
    </div>
  )
}

function ParamControl({ p, values, setValue, rawText, setRaw }: {
  p: SamplerParamDef
  values: SamplerValues
  setValue: (k: string, v: unknown) => void
  rawText: Record<string, string>
  setRaw: (p: SamplerParamDef, raw: string) => void
}) {
  const isSet = values[p.key] !== undefined
  const clear = <button type="button" className="mini" title="Unset (server default applies)" onClick={() => { setValue(p.key, undefined); setRaw(p, '') }}>×</button>
  const label = (
    <span className="sampler-label">
      {p.label} {isSet ? clear : null}
      {p.hint ? <small> {p.hint}</small> : null}
    </span>
  )
  if (p.type === 'bool') {
    return (
      <label className="sampler-row">{label}
        <select value={isSet ? String(values[p.key]) : ''} onChange={(e) => setValue(p.key, e.target.value === '' ? undefined : e.target.value === 'true')}>
          <option value="">unset (default: {String(p.raw_default ?? p.default)})</option>
          <option value="true">true</option>
          <option value="false">false</option>
        </select>
      </label>
    )
  }
  if (p.type === 'lines' || p.type === 'ints' || p.type === 'json') {
    return (
      <label className="sampler-row col">{label}
        <textarea rows={p.type === 'json' ? 2 : 3} value={rawText[p.key] ?? ''} placeholder={typeof p.hint === 'string' ? p.hint : ''} onChange={(e) => setRaw(p, e.target.value)} />
      </label>
    )
  }
  if (p.type === 'int' || p.type === 'float') {
    return (
      <label className="sampler-row">{label}
        <input type="number" min={p.min} max={p.max} step={p.step ?? (p.type === 'int' ? 1 : 'any')} placeholder={`unset (default ${String(p.default)})`}
          value={isSet ? String(values[p.key]) : ''} onChange={(e) => setRaw(p, e.target.value)} />
      </label>
    )
  }
  return (
    <label className="sampler-row">{label}
      <input type="text" placeholder={`unset`} value={isSet ? String(values[p.key]) : (rawText[p.key] ?? '')}
        onChange={(e) => setRaw(p, e.target.value)} />
    </label>
  )
}
