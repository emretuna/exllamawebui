import { useCallback, useEffect, useState } from 'react'
import { toast } from 'sonner'
import { api, apiJson, describeError } from '@/api/client'
import type { SamplerOverrideListResponse } from '@/api/types'
import { useAdminGate, useApp } from '@/appContext'
import type { SamplerOverrideEntry } from '@/sampler'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

function effectiveOverrides(r: SamplerOverrideListResponse): Record<string, SamplerOverrideEntry> {
  const base = (r.overrides ?? {}) as Record<string, SamplerOverrideEntry>
  const model = (r.model_overrides ?? {}) as Record<string, SamplerOverrideEntry>
  return { ...base, ...model }
}

function validateCustomOverrides(parsed: unknown): string | null {
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return 'Custom overrides must be a JSON object.'
  }
  if (Object.keys(parsed).length === 0) return 'Enter at least one override.'
  return null
}

export default function OverridePresetCard({
  overrides,
  onOverridesChange,
}: {
  overrides: Record<string, SamplerOverrideEntry> | null
  onOverridesChange: (o: Record<string, SamplerOverrideEntry> | null) => void
}) {
  const { gate, isAdmin } = useAdminGate()
  const { permission } = useApp()
  const [presets, setPresets] = useState<string[]>([])
  const [selectedPreset, setSelectedPreset] = useState<string | null>(null)
  const [modelPreset, setModelPreset] = useState<string | null>(null)
  const [presetSel, setPresetSel] = useState<string>('unset')
  const [custom, setCustom] = useState('')
  const [customError, setCustomError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      const r = await apiJson<SamplerOverrideListResponse>('/v1/sampling/overrides')
      const list = r.presets ?? []
      setPresets(list)
      setSelectedPreset(r.selected_preset ?? null)
      setModelPreset(r.model_preset ?? null)
      setPresetSel(r.selected_preset ? r.selected_preset : 'unset')
      onOverridesChange(effectiveOverrides(r))
    } catch {
      // Card shows its info line from whatever state exists; failures surface on Apply.
    }
  }, [onOverridesChange])

  useEffect(() => {
    void load()
  }, [load])

  const presetOptions = [...presets]
  if (selectedPreset && !presetOptions.includes(selectedPreset)) presetOptions.push(selectedPreset)

  const applyPreset = async () => {
    setBusy(true)
    try {
      if (presetSel === 'unset') {
        await api('/v1/sampling/override/unload', { method: 'POST', body: {} })
        toast.success('Sampler override unloaded')
      } else {
        await api('/v1/sampling/override/switch', { method: 'POST', body: { preset: presetSel } })
        toast.success(`Switched sampler preset to ${presetSel}`)
      }
      await load()
    } catch (e) {
      toast.error(describeError(e))
    } finally {
      setBusy(false)
    }
  }

  const applyCustom = async () => {
    setCustomError(null)
    let parsed: unknown
    try {
      parsed = JSON.parse(custom) as unknown
    } catch (e) {
      setCustomError(`Invalid JSON: ${e instanceof Error ? e.message : String(e)}`)
      return
    }
    const shapeError = validateCustomOverrides(parsed)
    if (shapeError) {
      setCustomError(shapeError)
      return
    }
    setBusy(true)
    try {
      await api('/v1/sampling/override/switch', { method: 'POST', body: { overrides: parsed } })
      toast.success('Custom sampler overrides applied')
      await load()
    } catch (e) {
      const message = describeError(e)
      setCustomError(message)
      toast.error(message)
    } finally {
      setBusy(false)
    }
  }

  const overrideCount = overrides ? Object.keys(overrides).length : 0
  const infoParts: string[] = []
  if (modelPreset) infoParts.push(`Model preset: ${modelPreset}.`)
  if (overrideCount > 0) infoParts.push(`${overrideCount} server override(s) in effect; unset controls show them as defaults.`)
  if (isAdmin || permission === 'admin') infoParts.push('Changing the preset affects every client of this server.')
  else infoParts.push('An admin key is required to change server sampler overrides.')

  return (
    <Card>
      <CardHeader>
        <CardTitle>Sampler override preset</CardTitle>
        <CardDescription>Server-side sampler overrides shared by every client.</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-3">
        <Field>
          <FieldLabel>Preset</FieldLabel>
          <Select value={presetSel} onValueChange={setPresetSel} disabled={gate.disabled}>
            <SelectTrigger className="w-full">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="unset">None</SelectItem>
              {presetOptions.map((p) => (
                <SelectItem key={p} value={p}>
                  {p}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </Field>
        <div className="flex flex-wrap gap-2">
          <Button {...gate} disabled={gate.disabled || busy} onClick={() => void applyPreset()}>
            Apply
          </Button>
        </div>
        <Field>
          <FieldLabel>Custom overrides (JSON)</FieldLabel>
          <Textarea
            rows={3}
            value={custom}
            disabled={gate.disabled}
            onChange={(e) => {
              setCustom(e.target.value)
              setCustomError(null)
            }}
            placeholder={'{"temperature": {"override": 0.7, "force": false}}'}
          />
          {customError ? <FieldError>{customError}</FieldError> : null}
        </Field>
        <div>
          <Button {...gate} disabled={gate.disabled || busy} variant="outline" onClick={() => void applyCustom()}>
            Apply custom
          </Button>
        </div>
        {infoParts.length > 0 ? <p className="text-sm text-muted-foreground">{infoParts.join(' ')}</p> : null}
      </CardContent>
    </Card>
  )
}
