import { useCallback, useEffect, useRef, useState } from 'react'
import { toast } from 'sonner'
import { api, apiJson, describeError, sseData } from '@/api/client'
import type { CompletionStreamChunk, ContinuationsResponse } from '@/api/types'
import PageHeader from '@/components/PageHeader'
import SamplerPanel from '@/components/SamplerPanel'
import { samplerParams } from '@/sampler'
import type { SamplerValues } from '@/sampler'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Textarea } from '@/components/ui/textarea'
import { applyGenerated, emptyCompletionAcc, reduceCompletionChunk, usageFromTimings } from '@/lib/completionStream'

const KEY = 'exllamawebui.notebook.v1'

function loadText(): string {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return parsed && typeof parsed === 'object' && 'text' in parsed && typeof parsed.text === 'string' ? parsed.text : ''
  } catch {
    return ''
  }
}

interface UndoSnapshot {
  text: string
  selectionStart: number
  selectionEnd: number
}

export default function NotebookPage() {
  const [text, setText] = useState(loadText)
  const [cursor, setCursor] = useState(0)
  const [selEnd, setSelEnd] = useState(0)
  const [values, setValues] = useState<SamplerValues>({ token_healing: true })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [statusLine, setStatusLine] = useState<string | null>(null)
  const [showCont, setShowCont] = useState(false)
  const [cont, setCont] = useState<ContinuationsResponse | null>(null)
  const [maxTokens, setMaxTokens] = useState('')
  const [hasUndo, setHasUndo] = useState(false)
  const taRef = useRef<HTMLTextAreaElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const contAbort = useRef<AbortController | null>(null)
  const undoRef = useRef<UndoSnapshot | null>(null)

  useEffect(() => {
    const t = setTimeout(() => {
      try {
        localStorage.setItem(KEY, JSON.stringify({ text }))
      } catch {
        // storage unavailable
      }
    }, 300)
    return () => clearTimeout(t)
  }, [text])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && abortRef.current) abortRef.current.abort()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  const trackCursor = () => {
    const ta = taRef.current
    if (!ta) return
    setCursor(ta.selectionStart ?? 0)
    setSelEnd(ta.selectionEnd ?? 0)
  }

  const placeCaret = (pos: number) => {
    requestAnimationFrame(() => {
      const el = taRef.current
      if (el) {
        el.focus()
        el.setSelectionRange(pos, pos)
      }
      setCursor(pos)
      setSelEnd(pos)
    })
  }

  const insertAtCursor = useCallback(
    (inserted: string) => {
      const ta = taRef.current
      const start = ta?.selectionStart ?? cursor
      const end = ta?.selectionEnd ?? selEnd
      const { text: next, cursor: nextCursor } = applyGenerated(text, start, end, inserted)
      setText(next)
      placeCaret(nextCursor)
    },
    [cursor, selEnd, text],
  )

  const generate = async (mode: 'step' | 'generate') => {
    if (busy) return
    setError(null)
    setStatusLine(null)
    const ta = taRef.current
    const start = ta?.selectionStart ?? cursor
    const end = ta?.selectionEnd ?? selEnd
    const base = text
    undoRef.current = { text: base, selectionStart: start, selectionEnd: end }
    setHasUndo(true)
    const prompt = base.slice(0, start)
    const maxTok = parseInt(maxTokens, 10)
    const body: Record<string, unknown> = {
      prompt,
      stream: true,
      ...(mode === 'step' ? { stop_after_output: true } : maxTok > 0 ? { max_tokens: maxTok } : {}),
      ...samplerParams(values),
    }
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setBusy(true)
    let acc = emptyCompletionAcc()
    try {
      const res = await api('/v1/completions', { method: 'POST', body, signal: ctrl.signal })
      for await (const data of sseData(res)) {
        if (data === '[DONE]') break
        let chunk: CompletionStreamChunk
        try {
          chunk = JSON.parse(data) as CompletionStreamChunk
        } catch {
          continue
        }
        acc = reduceCompletionChunk(acc, chunk)
        const applied = applyGenerated(base, start, end, acc.inserted)
        setText(applied.text)
        const el = taRef.current
        if (el) {
          try {
            el.setSelectionRange(applied.cursor, applied.cursor)
          } catch {
            // textarea disabled while generating: caret placement is best-effort
          }
        }
        if (acc.promptProgress) {
          const processed = acc.promptProgress.processed_tokens ?? acc.promptProgress.processed ?? '?'
          const total = acc.promptProgress.total_tokens ?? acc.promptProgress.total ?? '?'
          setStatusLine(`Processing prompt: ${processed}/${total}`)
        }
      }
      const usage = usageFromTimings(acc.timings)
      const parts: string[] = []
      if (acc.finishReason) parts.push(acc.finishReason)
      if (usage) {
        parts.push(
          `completion ${usage.completion_tokens} @ ${usage.completion_tokens_per_sec.toFixed(1)} tok/s · prompt ${usage.prompt_tokens} (cached ${usage.prompt_tokens_details.cached_tokens}) @ ${usage.prompt_tokens_per_sec.toFixed(1)} tok/s`,
        )
      }
      setStatusLine(parts.length ? parts.join(' · ') : null)
    } catch (e) {
      if (!ctrl.signal.aborted) {
        const msg = describeError(e)
        setError(msg)
        toast.error(msg)
      }
    } finally {
      setBusy(false)
      abortRef.current = null
    }
  }

  const undoLast = () => {
    const snap = undoRef.current
    if (!snap || busy) return
    setText(snap.text)
    undoRef.current = null
    setHasUndo(false)
    requestAnimationFrame(() => {
      const el = taRef.current
      if (el) {
        el.focus()
        el.setSelectionRange(snap.selectionStart, snap.selectionEnd)
      }
      setCursor(snap.selectionStart)
      setSelEnd(snap.selectionEnd)
    })
  }

  const promptForCont = text.slice(0, cursor)

  useEffect(() => {
    if (!showCont) return
    const t = setTimeout(() => {
      contAbort.current?.abort()
      const ctrl = new AbortController()
      contAbort.current = ctrl
      if (!promptForCont) {
        setCont(null)
        return
      }
      void apiJson<ContinuationsResponse>('/v1/continuations', {
        method: 'POST',
        body: { prompt: promptForCont, max_options: 10, max_branch_tokens: 20, ...samplerParams(values) },
        signal: ctrl.signal,
      })
        .then(setCont)
        .catch((e) => {
          if (!ctrl.signal.aborted) {
            const msg = describeError(e)
            setError(msg)
            toast.error(msg)
          }
        })
    }, 400)
    return () => clearTimeout(t)
  }, [showCont, text, cursor, values, promptForCont])

  return (
    <div>
      <PageHeader title="Notebook" description="Raw-text completion: the prompt is the text before the caret; a selection is replaced by the generated text." />
      <div className="flex items-start gap-4">
        <div className="flex min-w-0 flex-1 flex-col gap-3">
          <Card>
            <CardContent className="flex flex-wrap items-center gap-2 pt-4">
              {busy ? (
                <Button variant="destructive" onClick={() => abortRef.current?.abort()}>
                  Stop
                </Button>
              ) : (
                <>
                  <Button onClick={() => void generate('step')}>Step (Ctrl+Enter)</Button>
                  <Button variant="outline" onClick={() => void generate('generate')}>
                    Generate (Ctrl+Shift+Enter)
                  </Button>
                </>
              )}
              <Button variant="outline" disabled={busy || !hasUndo} onClick={undoLast}>
                Undo last generation
              </Button>
              <Field className="w-36">
                <FieldLabel>Max tokens (Generate)</FieldLabel>
                <Input type="number" min={0} value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} placeholder="unset" />
              </Field>
              <div className="flex items-center gap-2">
                <Switch id="notebook-continuations" checked={showCont} onCheckedChange={setShowCont} />
                <Label htmlFor="notebook-continuations">Continuations</Label>
              </div>
            </CardContent>
          </Card>

          <div className="typeset typeset-notes">
          <Textarea
            ref={taRef}
            rows={18}
            className="font-mono"
            value={text}
            disabled={busy}
            placeholder="Write raw text. Prompt = text before cursor; selection replaced by generated text."
            onChange={(e) => {
              setText(e.target.value)
              setCursor(e.target.selectionStart ?? 0)
              setSelEnd(e.target.selectionEnd ?? 0)
            }}
            onSelect={trackCursor}
            onClick={trackCursor}
            onKeyUp={trackCursor}
            onKeyDown={(e) => {
              if (e.key === 'Escape' && busy) abortRef.current?.abort()
              if (e.key === 'Enter' && e.ctrlKey && e.shiftKey) {
                e.preventDefault()
                void generate('generate')
              } else if (e.key === 'Enter' && e.ctrlKey) {
                e.preventDefault()
                void generate('step')
              }
            }}
          />
          </div>
          {statusLine ? <p className="text-sm text-muted-foreground">{statusLine}</p> : null}
          {error ? (
            <Alert variant="destructive">
              <AlertTitle>Generation failed</AlertTitle>
              <AlertDescription className="whitespace-pre-wrap">{error}</AlertDescription>
            </Alert>
          ) : null}
        </div>

        <aside className="flex w-80 shrink-0 flex-col gap-3">
          <SamplerPanel mode="raw" values={values} onChange={setValues} excludeKeys={['max_tokens']} />
          {showCont ? (
            <Card>
              <CardHeader>
                <CardTitle>Continuations</CardTitle>
              </CardHeader>
              <CardContent>
                {!promptForCont ? (
                  <Empty>
                    <EmptyHeader>
                      <EmptyTitle>Place the cursor after some text</EmptyTitle>
                    </EmptyHeader>
                  </Empty>
                ) : !cont ? (
                  <p className="text-sm text-muted-foreground">Loading continuations…</p>
                ) : (
                  <div className="flex flex-col gap-2">
                    <p className="text-xs text-muted-foreground">
                      {cont.candidates} candidates · truncated: {String(cont.truncated)} · {cont.generated_tokens} tokens in {cont.time.toFixed(2)}s
                    </p>
                    {cont.options.map((o, i) => (
                      <Button key={i} variant="outline" className="h-auto justify-start py-2 text-left whitespace-normal" onClick={() => insertAtCursor(o.text)}>
                        <span className="flex-1">
                          <strong>{o.first}</strong>
                          {o.text.slice(o.first.length)}
                        </span>
                        <Badge variant="secondary">{(o.prob * 100).toFixed(1)}%</Badge>
                        <span className="text-muted-foreground">{o.end}</span>
                      </Button>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          ) : null}
        </aside>
      </div>
    </div>
  )
}
