import { useState } from 'react'
import { X } from 'lucide-react'
import type { SamplerGroupDef, SamplerParamDef } from '@/api/types'
import { boolDefaultValue, numericText, scalarText } from '@/lib/defaultText'
import { effectiveDefault, isForced, parseSamplerText, samplersSchema } from '@/sampler'
import type { SamplerOverrideEntry, SamplerValues } from '@/sampler'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Button } from '@/components/ui/button'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Textarea } from '@/components/ui/textarea'

const SCHEMA = samplersSchema

function visibleGroups(mode: 'chat' | 'raw', excludeKeys: string[]): SamplerGroupDef[] {
  return SCHEMA.groups
    .filter((g) => !g.mode || g.mode === mode)
    .map((g) => ({ ...g, params: g.params.filter((p) => (!p.mode || p.mode === mode) && !excludeKeys.includes(p.key)) }))
    .filter((g) => g.params.length > 0)
}

function formatDefault(v: unknown): string {
  if (v === undefined || v === null || v === '') return ''
  return typeof v === 'object' ? JSON.stringify(v) : String(v)
}

function formatRaw(value: unknown, type: string): string {
  if (value === undefined) return ''
  if (type === 'lines' && Array.isArray(value)) return value.map(String).join('\n')
  if (type === 'ints' && Array.isArray(value)) return value.map(String).join(', ')
  if (type === 'json') return typeof value === 'string' ? value : JSON.stringify(value)
  return typeof value === 'string' ? value : String(value)
}

interface Props {
  mode: 'chat' | 'raw'
  values: SamplerValues
  onChange: (v: SamplerValues) => void
  excludeKeys?: string[]
  overrides?: Record<string, SamplerOverrideEntry> | null
}

export default function SamplerPanel({ mode, values, onChange, excludeKeys = [], overrides }: Props) {
  const groups = visibleGroups(mode, excludeKeys)
  const storageKey = `exllamawebui.samplers.open.${mode}`
  const [rawText, setRawText] = useState<Record<string, string>>({})
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [openItems, setOpenItems] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem(storageKey)
      if (raw) {
        const parsed = JSON.parse(raw) as unknown
        if (Array.isArray(parsed)) return parsed.filter((x): x is string => typeof x === 'string')
      }
    } catch {
      // fall through to schema defaults
    }
    return groups.filter((g) => g.open).map((g) => g.name)
  })

  const setValue = (key: string, val: unknown) => {
    const next = { ...values }
    if (val === undefined) delete next[key]
    else next[key] = val
    onChange(next)
  }

  const handleOpenChange = (next: string[]) => {
    setOpenItems(next)
    try {
      localStorage.setItem(storageKey, JSON.stringify(next))
    } catch {
      // storage unavailable
    }
  }

  const clearParam = (p: SamplerParamDef) => {
    setRawText((r) => ({ ...r, [p.key]: '' }))
    setErrors((e) => {
      const next = { ...e }
      delete next[p.key]
      return next
    })
    setValue(p.key, undefined)
  }

  const handleTextParam = (p: SamplerParamDef, raw: string) => {
    setRawText((r) => ({ ...r, [p.key]: raw }))
    if (raw.trim() === '') {
      setErrors((e) => {
        const next = { ...e }
        delete next[p.key]
        return next
      })
      setValue(p.key, undefined)
      return
    }
    const result = parseSamplerText(p, raw)
    if (result.ok) {
      setErrors((e) => {
        const next = { ...e }
        delete next[p.key]
        return next
      })
      setValue(p.key, result.value)
    } else {
      setErrors((e) => ({ ...e, [p.key]: result.error }))
      setValue(p.key, undefined)
    }
  }

  const handleNumberParam = (p: SamplerParamDef, raw: string) => {
    if (raw === '') {
      setErrors((e) => {
        const next = { ...e }
        delete next[p.key]
        return next
      })
      setValue(p.key, undefined)
      return
    }
    const result = parseSamplerText(p, raw)
    if (result.ok) {
      setErrors((e) => {
        const next = { ...e }
        delete next[p.key]
        return next
      })
      setValue(p.key, result.value)
    } else {
      setErrors((e) => ({ ...e, [p.key]: result.error }))
      setValue(p.key, undefined)
    }
  }

  return (
    <Accordion type="multiple" value={openItems} onValueChange={handleOpenChange}>
      {groups.map((g) => (
        <AccordionItem key={g.name} value={g.name}>
          <AccordionTrigger>{g.name}</AccordionTrigger>
          <AccordionContent>
            <div className="flex flex-col gap-4">
              {g.params.map((p) => {
                const isSet = values[p.key] !== undefined
                const forced = isForced(p, overrides)
                const effDefault = effectiveDefault(p, overrides)
                const boolDefault = boolDefaultValue(effDefault)
                const error = errors[p.key]
                const showClear = isSet || (rawText[p.key] !== undefined && rawText[p.key] !== '')
                const title = forced ? 'Forced by a server override' : undefined
                return (
                  <Field key={p.key}>
                    <FieldLabel>
                      <span className="flex items-center gap-1">
                        {p.label}
                        {showClear ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-xs"
                            title="Unset (server default applies)"
                            aria-label={`Unset ${p.label}`}
                            onClick={() => clearParam(p)}
                          >
                            <X />
                          </Button>
                        ) : null}
                      </span>
                    </FieldLabel>
                    {p.type === 'bool' ? (
                      <RadioGroup
                        value={isSet ? String(values[p.key]) : boolDefault !== null ? String(boolDefault) : 'unset'}
                        disabled={forced}
                        title={title}
                        className="flex flex-wrap gap-4"
                        onValueChange={(v) => setValue(p.key, v === 'unset' ? undefined : v === 'true')}
                      >
                        {[
                          ...(boolDefault !== null
                            ? []
                            : [
                                {
                                  value: 'unset',
                                  label: formatDefault(effDefault) ? `Unset · default ${formatDefault(effDefault)}` : 'Unset',
                                },
                              ]),
                          { value: 'true', label: 'True' },
                          { value: 'false', label: 'False' },
                        ].map((option) => (
                          <Field key={option.value} orientation="horizontal">
                            <RadioGroupItem value={option.value} id={`${p.key}-${option.value}`} />
                            <FieldLabel htmlFor={`${p.key}-${option.value}`}>{option.label}</FieldLabel>
                          </Field>
                        ))}
                      </RadioGroup>
                    ) : p.type === 'int' || p.type === 'float' ? (
                      <Input
                        type="number"
                        title={title}
                        disabled={forced}
                        min={p.min}
                        max={p.max}
                        step={p.step ?? (p.type === 'int' ? 1 : 'any')}
                        placeholder={`Unset · default ${formatDefault(effDefault)}`}
                        value={isSet ? String(values[p.key]) : numericText(effDefault)}
                        onChange={(e) => handleNumberParam(p, e.target.value)}
                      />
                    ) : p.type === 'lines' || p.type === 'ints' || p.type === 'json' ? (
                      <Textarea
                        title={title}
                        disabled={forced}
                        rows={p.type === 'json' ? 2 : 3}
                        placeholder={p.hint ?? ''}
                        value={rawText[p.key] ?? formatRaw(isSet ? values[p.key] : effDefault, p.type)}
                        onChange={(e) => handleTextParam(p, e.target.value)}
                      />
                    ) : (
                      <Input
                        title={title}
                        disabled={forced}
                        placeholder={`Unset · default ${formatDefault(effDefault)}`}
                        value={isSet ? String(values[p.key]) : (rawText[p.key] ?? scalarText(effDefault))}
                        onChange={(e) => handleTextParam(p, e.target.value)}
                      />
                    )}
                    {p.hint ? <FieldDescription>{p.hint}</FieldDescription> : null}
                    {error ? <FieldError>{error}</FieldError> : null}
                  </Field>
                )
              })}
            </div>
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  )
}
