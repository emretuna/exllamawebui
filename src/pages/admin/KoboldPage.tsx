import { useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { ApiError, api, apiJson, describeError, sseData } from '@/api/client'
import type { KoboldGenerateResponse, KoboldStreamChunk } from '@/api/types'
import PageHeader from '@/components/PageHeader'
import SamplerPanel from '@/components/SamplerPanel'
import ToggleField from '@/components/ToggleField'
import { samplerParams } from '@/sampler'
import type { SamplerValues } from '@/sampler'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Skeleton } from '@/components/ui/skeleton'
import { Textarea } from '@/components/ui/textarea'

type ProbeState = { kind: 'loading' } | { kind: 'disabled' } | { kind: 'error'; message: string } | { kind: 'ok' }

export default function KoboldPage() {
  const [probe, setProbe] = useState<ProbeState>({ kind: 'loading' })
  const [version, setVersion] = useState('')
  const [extraVersion, setExtraVersion] = useState('')
  const [model, setModel] = useState('')
  const [maxLen, setMaxLen] = useState<number | null>(null)
  const [softPrompts, setSoftPrompts] = useState<string[]>([])
  const [prompt, setPrompt] = useState('')
  const [genkey, setGenkey] = useState('')
  const [useDefaultBadwords, setUseDefaultBadwords] = useState(false)
  const [values, setValues] = useState<SamplerValues>({})
  const [out, setOut] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [checkResult, setCheckResult] = useState('')
  const [tcPrompt, setTcPrompt] = useState('')
  const [tcResult, setTcResult] = useState('')
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        const m = await apiJson<{ result: string }>('/api/v1/model')
        setModel(m.result)
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) setProbe({ kind: 'disabled' })
        else setProbe({ kind: 'error', message: describeError(e) })
        return
      }
      setProbe({ kind: 'ok' })
      try {
        setVersion((await apiJson<{ result: string }>('/api/v1/info/version')).result)
      } catch {
        // header fields are best-effort
      }
      try {
        const r = await apiJson<{ result: string; version: string }>('/api/extra/version')
        setExtraVersion(`${r.result} ${r.version}`)
      } catch {
        // best-effort
      }
      try {
        setMaxLen((await apiJson<{ value: number }>('/api/v1/config/max_length')).value)
      } catch {
        // best-effort
      }
      try {
        setSoftPrompts((await apiJson<{ values: string[] }>('/api/v1/config/soft_prompts_list')).values ?? [])
      } catch {
        // best-effort
      }
    })()
  }, [])

  const runGenerate = async (stream: boolean) => {
    setError(null)
    setOut('')
    const key = genkey || crypto.randomUUID()
    if (!genkey) setGenkey(key)
    const body: Record<string, unknown> = {
      prompt,
      genkey: key,
      use_default_badwordsids: useDefaultBadwords,
      ...samplerParams(values),
    }
    const ctrl = new AbortController()
    abortRef.current = ctrl
    try {
      if (!stream) {
        const r = await apiJson<KoboldGenerateResponse>('/api/v1/generate', { method: 'POST', body, signal: ctrl.signal })
        setOut(r.results?.[0]?.text ?? '')
      } else {
        const res = await api('/api/extra/generate/stream', { method: 'POST', body, signal: ctrl.signal })
        let acc = ''
        for await (const data of sseData(res)) {
          if (data === '[DONE]') break
          try {
            const c = JSON.parse(data) as KoboldStreamChunk
            if (c.token) {
              acc += c.token
              setOut(acc)
            }
          } catch {
            // non-JSON stream lines are ignored
          }
        }
      }
    } catch (e) {
      if (!ctrl.signal.aborted) {
        const msg = describeError(e)
        setError(msg)
        toast.error(msg)
      }
    } finally {
      if (abortRef.current === ctrl) abortRef.current = null
    }
  }

  const doAbort = async () => {
    try {
      await api('/api/extra/abort', { method: 'POST', body: { genkey } })
      abortRef.current?.abort()
    } catch (e) {
      const msg = describeError(e)
      setError(msg)
      toast.error(msg)
    }
  }

  const doCheck = async () => {
    try {
      const r = await apiJson<KoboldGenerateResponse>(`/api/extra/generate/check?genkey=${encodeURIComponent(genkey)}`)
      setCheckResult(JSON.stringify(r, null, 2))
    } catch (e) {
      const msg = describeError(e)
      setError(msg)
      toast.error(msg)
    }
  }

  const doTokenCount = async () => {
    try {
      const r = await apiJson<{ value: number; ids: number[] }>('/api/extra/tokencount', { method: 'POST', body: { prompt: tcPrompt } })
      setTcResult(`${r.value} tokens: ${r.ids.join(', ')}`)
    } catch (e) {
      const msg = describeError(e)
      setError(msg)
      toast.error(msg)
    }
  }

  return (
    <div>
      <PageHeader title="Kobold" description="Kobold generation API tester." />
      {probe.kind === 'loading' ? (
        <div className="flex flex-col gap-2" aria-busy="true">
          <Skeleton className="h-24 w-full" />
          <Skeleton className="h-24 w-2/3" />
        </div>
      ) : probe.kind === 'disabled' ? (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>Kobold API not enabled (add kobold to network.api_servers in TabbyAPI config)</EmptyTitle>
          </EmptyHeader>
        </Empty>
      ) : probe.kind === 'error' ? (
        <Alert variant="destructive">
          <AlertTitle>Kobold probe failed</AlertTitle>
          <AlertDescription className="whitespace-pre-wrap">{probe.message}</AlertDescription>
        </Alert>
      ) : (
        <div className="flex flex-col gap-4">
          <p className="text-sm">
            Version: {version || '—'} · {extraVersion || '—'} · Model: {model || '—'} · Max length: {maxLen ?? '—'}
          </p>
          <p className="text-sm text-muted-foreground">Soft prompts (read-only): {softPrompts.length ? softPrompts.join(', ') : '(none)'}</p>
          {error ? (
            <Alert variant="destructive">
              <AlertTitle>Kobold request failed</AlertTitle>
              <AlertDescription className="whitespace-pre-wrap">{error}</AlertDescription>
            </Alert>
          ) : null}
          <Card>
            <CardHeader>
              <CardTitle>Generate</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <Field>
                <FieldLabel>Prompt</FieldLabel>
                <Textarea rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} />
              </Field>
              <Field className="w-80">
                <FieldLabel>Genkey</FieldLabel>
                <Input value={genkey} onChange={(e) => setGenkey(e.target.value)} placeholder="(auto)" />
              </Field>
              <ToggleField id="kobold-badwords" label="use_default_badwordsids" checked={useDefaultBadwords} onCheckedChange={setUseDefaultBadwords} />
              <SamplerPanel mode="raw" values={values} onChange={setValues} />
              <div className="flex flex-wrap gap-2">
                <Button onClick={() => void runGenerate(false)}>Generate</Button>
                <Button variant="outline" onClick={() => void runGenerate(true)}>
                  Stream
                </Button>
                <Button
                  variant="outline"
                  onClick={async () => {
                    abortRef.current?.abort()
                    await doAbort()
                  }}
                >
                  Abort
                </Button>
                <Button variant="outline" onClick={() => void doCheck()}>
                  Check
                </Button>
              </div>
              {out ? <pre className="bg-muted overflow-auto rounded-md p-3 text-xs whitespace-pre-wrap">{out}</pre> : null}
              {checkResult ? <pre className="bg-muted overflow-auto rounded-md p-3 text-xs whitespace-pre-wrap">{checkResult}</pre> : null}
            </CardContent>
          </Card>
          <Card>
            <CardHeader>
              <CardTitle>Token count</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <Field>
                <FieldLabel>Prompt</FieldLabel>
                <Textarea rows={2} value={tcPrompt} onChange={(e) => setTcPrompt(e.target.value)} />
              </Field>
              <div>
                <Button variant="outline" onClick={() => void doTokenCount()}>
                  Count tokens
                </Button>
              </div>
              {tcResult ? <p className="text-sm">{tcResult}</p> : null}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  )
}
