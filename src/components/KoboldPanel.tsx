import { useEffect, useRef, useState } from 'react'
import { api, apiJson, describeError, sseData } from '../api/client'
import type { KoboldGenerateResponse, KoboldStreamChunk } from '../api/types'
import SamplerPanel from './SamplerPanel'
import { samplerParams, type SamplerValues } from '../sampler'

export default function KoboldPanel() {
  const [enabled, setEnabled] = useState<boolean | null>(null)
  const [version, setVersion] = useState('')
  const [extraVersion, setExtraVersion] = useState('')
  const [model, setModel] = useState('')
  const [maxLen, setMaxLen] = useState<number | null>(null)
  const [softPrompts, setSoftPrompts] = useState<string[]>([])
  const [prompt, setPrompt] = useState('')
  const [values, setValues] = useState<SamplerValues>({})
  const [rawText, setRawText] = useState<Record<string, string>>({})
  const [out, setOut] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [genkey, setGenkey] = useState('')
  const [checkResult, setCheckResult] = useState('')
  const [tcPrompt, setTcPrompt] = useState('')
  const [tcResult, setTcResult] = useState('')
  const abortRef = useRef<AbortController | null>(null)

  useEffect(() => {
    void (async () => {
      try {
        const m = await apiJson<{ result: string }>('/api/v1/model')
        setEnabled(true)
        setModel(m.result)
      } catch { setEnabled(false); return }
      try { setVersion((await apiJson<{ result: string }>('/api/v1/info/version')).result) } catch { /* ignore */ }
      try { const r = await apiJson<{ result: string; version: string }>('/api/extra/version'); setExtraVersion(`${r.result} ${r.version}`) } catch { /* ignore */ }
      try { setMaxLen((await apiJson<{ value: number }>('/api/v1/config/max_length')).value) } catch { /* ignore */ }
      try { setSoftPrompts((await apiJson<{ values: string[] }>('/api/v1/config/soft_prompts_list')).values ?? []) } catch { /* ignore */ }
    })()
  }, [])

  const runGenerate = async (stream: boolean) => {
    setError(null); setOut('')
    const key = genkey || crypto.randomUUID()
    setGenkey(key)
    const body = { prompt, genkey: key, ...samplerParams(values) }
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
          try { const c = JSON.parse(data) as KoboldStreamChunk; if (c.token) { acc += c.token; setOut(acc) } } catch { /* ignore */ }
        }
      }
    } catch (e) { if (!ctrl.signal.aborted) setError(describeError(e)) }
  }

  const doAbort = async () => {
    try { await api('/api/extra/abort', { method: 'POST', body: { genkey } }); abortRef.current?.abort() }
    catch (e) { setError(describeError(e)) }
  }
  const doCheck = async () => {
    try {
      const r = await apiJson<KoboldGenerateResponse>(`/api/extra/generate/check?genkey=${encodeURIComponent(genkey)}`)
      setCheckResult(JSON.stringify(r))
    } catch (e) { setError(describeError(e)) }
  }
  const doTokenCount = async () => {
    try {
      const r = await apiJson<{ value: number; ids: number[] }>('/api/extra/tokencount', { method: 'POST', body: { prompt: tcPrompt } })
      setTcResult(`${r.value} tokens: ${r.ids.join(', ')}`)
    } catch (e) { setError(describeError(e)) }
  }

  if (enabled === null) return <div className="panel"><h2>Kobold</h2><p className="hint">Probing Kobold API…</p></div>
  if (!enabled) return <div className="panel"><h2>Kobold</h2><p>Kobold API not enabled (add <code>kobold</code> to <code>network.api_servers</code> in TabbyAPI config)</p></div>

  return (
    <div className="panel">
      <h2>Kobold</h2>
      <p>Version: {version || '—'} · {extraVersion || '—'} · Model: {model || '—'} · Max length: {maxLen ?? '—'}</p>
      <p className="hint">Soft prompts (read-only): {softPrompts.length ? softPrompts.join(', ') : '(none)'}</p>
      {error && <div className="error-text">{error}</div>}
      <label>Prompt <textarea rows={4} value={prompt} onChange={(e) => setPrompt(e.target.value)} /></label>
      <label>Genkey <input value={genkey} onChange={(e) => setGenkey(e.target.value)} placeholder="(auto)" /></label>
      <SamplerPanel mode="raw" values={values} onChange={setValues} rawText={rawText} onRawText={(k, v) => setRawText((r) => ({ ...r, [k]: v }))} />
      <div className="row">
        <button onClick={() => void runGenerate(false)}>Generate</button>
        <button onClick={() => void runGenerate(true)}>Stream</button>
        <button onClick={() => abortRef.current?.abort()}>Stop (local)</button>
        <button onClick={() => void doAbort()}>Abort</button>
        <button onClick={() => void doCheck()}>Check</button>
      </div>
      {out && <pre className="json">{out}</pre>}
      {checkResult && <pre className="json">{checkResult}</pre>}
      <label>Token count prompt <textarea rows={2} value={tcPrompt} onChange={(e) => setTcPrompt(e.target.value)} /></label>
      <button onClick={() => void doTokenCount()}>Count tokens</button>
      {tcResult && <p>{tcResult}</p>}
    </div>
  )
}
