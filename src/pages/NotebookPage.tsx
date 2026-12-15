import { useCallback, useEffect, useRef, useState } from 'react'
import { api, apiJson, describeError, sseData } from '../api/client'
import type { CompletionStreamChunk, ContinuationsResponse } from '../api/types'
import SamplerPanel from '../components/SamplerPanel'
import { samplerParams, type SamplerValues } from '../sampler'

const KEY = 'exllamawebui.notebook.v1'

function loadText(): string {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '{}')
    return parsed && typeof parsed === 'object' && 'text' in parsed && typeof parsed.text === 'string' ? parsed.text : ''
  } catch { return '' }
}

export default function NotebookPage() {
  const [text, setText] = useState(loadText)
  const [cursor, setCursor] = useState(0)
  const [selEnd, setSelEnd] = useState(0)
  const [values, setValues] = useState<SamplerValues>({ token_healing: true })
  const [rawText, setRawText] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [showCont, setShowCont] = useState(false)
  const [cont, setCont] = useState<ContinuationsResponse | null>(null)
  const [maxTokens, setMaxTokens] = useState('')
  const taRef = useRef<HTMLTextAreaElement>(null)
  const abortRef = useRef<AbortController | null>(null)
  const contAbort = useRef<AbortController | null>(null)

  useEffect(() => {
    const t = setTimeout(() => { try { localStorage.setItem(KEY, JSON.stringify({ text })) } catch { /* ignore */ } }, 300)
    return () => clearTimeout(t)
  }, [text])

  const trackCursor = () => {
    const ta = taRef.current
    if (!ta) return
    setCursor(ta.selectionStart ?? 0)
    setSelEnd(ta.selectionEnd ?? 0)
  }

  const insertAtCursor = useCallback((inserted: string) => {
    const ta = taRef.current
    const start = ta?.selectionStart ?? cursor
    const end = ta?.selectionEnd ?? selEnd
    const next = text.slice(0, start) + inserted + text.slice(end)
    setText(next)
    requestAnimationFrame(() => {
      const el = taRef.current
      if (el) { el.focus(); const pos = start + inserted.length; el.setSelectionRange(pos, pos); setCursor(pos); setSelEnd(pos) }
    })
  }, [cursor, selEnd, text])

  const generate = async (mode: 'step' | 'generate') => {
    if (busy) return
    setError(null)
    const prompt = text.slice(0, cursor)
    const body: Record<string, unknown> = { prompt, stream: true, ...samplerParams(values) }
    if (mode === 'step') body.stop_after_output = true
    if (mode === 'generate' && maxTokens.trim()) body.max_tokens = parseInt(maxTokens, 10)
    const ctrl = new AbortController()
    abortRef.current = ctrl
    setBusy(true)
    let inserted = ''
    try {
      const res = await api('/v1/completions', { method: 'POST', body, signal: ctrl.signal })
      for await (const data of sseData(res)) {
        if (data === '[DONE]') break
        let chunk: CompletionStreamChunk
        try { chunk = JSON.parse(data) as CompletionStreamChunk } catch { continue }
        const t = chunk.choices?.[0]?.text
        if (t) { inserted += t; insertAtCursorLive(t) }
      }
    } catch (e) {
      if (!ctrl.signal.aborted) setError(describeError(e))
    } finally {
      setBusy(false)
      abortRef.current = null
      void inserted
    }
  }

  // Insert streamed text accounting for text already changed by prior chunks:
  // track via ref mirror of the textarea content.
  const liveRef = useRef<{ base: string; start: number; end: number; insertedLen: number } | null>(null)
  const insertAtCursorLive = (t: string) => {
    if (!liveRef.current) {
      const ta = taRef.current
      liveRef.current = { base: text, start: ta?.selectionStart ?? cursor, end: ta?.selectionEnd ?? selEnd, insertedLen: 0 }
    }
    const L = liveRef.current
    const next = L.base.slice(0, L.start) + t + L.base.slice(L.end)
    L.base = next
    L.insertedLen += t.length
    L.end = L.start + L.insertedLen
    setText(next)
    const ta = taRef.current
    if (ta) { const pos = L.start + L.insertedLen; ta.setSelectionRange(pos, pos) }
  }
  const beginLive = () => { liveRef.current = null }

  const step = () => { beginLive(); void generate('step') }
  const gen = () => { beginLive(); void generate('generate') }

  useEffect(() => {
    if (!showCont) return
    const t = setTimeout(() => {
      contAbort.current?.abort()
      const ctrl = new AbortController()
      contAbort.current = ctrl
      const prompt = text.slice(0, cursor)
      if (!prompt) { setCont(null); return }
      void apiJson<ContinuationsResponse>('/v1/continuations', {
        method: 'POST',
        body: { prompt, max_options: 10, max_branch_tokens: 20, ...samplerParams(values) },
        signal: ctrl.signal,
      }).then(setCont).catch((e) => { if (!ctrl.signal.aborted) setError(describeError(e)) })
    }, 400)
    return () => clearTimeout(t)
  }, [showCont, text, cursor, values])

  return (
    <div className="maincol">
      <h1>Notebook</h1>
      <textarea ref={taRef} rows={16} value={text} disabled={busy} placeholder="Write raw text. Prompt = text before cursor; selection replaced by generated text."
        onChange={(e) => { setText(e.target.value); setCursor(e.target.selectionStart ?? 0); setSelEnd(e.target.selectionEnd ?? 0) }}
        onSelect={trackCursor} onClick={trackCursor} onKeyUp={trackCursor}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && busy) { abortRef.current?.abort() }
          if (e.key === 'Enter' && e.ctrlKey && e.shiftKey) { e.preventDefault(); gen() }
          else if (e.key === 'Enter' && e.ctrlKey) { e.preventDefault(); step() }
        }} />
      {error && <div className="banner error">{error}</div>}
      <div className="row">
        {busy ? <button onClick={() => abortRef.current?.abort()}>Stop</button> : <>
          <button className="primary" onClick={step}>Step (Ctrl+Enter)</button>
          <button onClick={gen}>Generate (Ctrl+Shift+Enter)</button>
        </>}
        <label style={{ flexDirection: 'row' }}>Max tokens (Generate) <input type="number" min={0} value={maxTokens} onChange={(e) => setMaxTokens(e.target.value)} placeholder="unset" /></label>
        <label style={{ flexDirection: 'row' }}><input type="checkbox" checked={showCont} onChange={(e) => setShowCont(e.target.checked)} /> Continuations</label>
      </div>
      <SamplerPanel mode="raw" values={values} onChange={setValues} excludeKeys={['max_tokens']} rawText={rawText} onRawText={(k, v) => setRawText((r) => ({ ...r, [k]: v }))} />
      {showCont && (
        <div className="panel">
          <h3>Continuations</h3>
          {!cont && <p className="hint">No options yet — type text and place the cursor.</p>}
          {cont && (
            <>
              <p className="hint">{cont.candidates} candidates · truncated: {String(cont.truncated)} · {cont.generated_tokens} tokens in {cont.time.toFixed(2)}s</p>
              <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
                {cont.options.map((o, i) => (
                  <button key={i} style={{ textAlign: 'left' }} onClick={() => insertAtCursor(o.text)}>
                    <strong>{o.first}</strong> {o.text.slice(o.first.length)} — {(o.prob * 100).toFixed(1)}% · ends: {o.end}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}
    </div>
  )
}
