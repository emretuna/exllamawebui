import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkMath from 'remark-math'
import rehypeKatex from 'rehype-katex'
import rehypeHighlight from 'rehype-highlight'
import { api, apiJson, describeError, sseData } from '../api/client'
import type { ChatMessageIn, ChatStreamChunk, SamplerOverrideListResponse, UsageStats } from '../api/types'
import SamplerPanel from '../components/SamplerPanel'
import { samplerParams, type SamplerValues } from '../sampler'
import { useApp, ADMIN_HINT } from '../appContext'
import { announceModelChange, settings, updateSettings } from '../settings'

interface Msg { role: string; content: string; reasoning?: string; imageDataUrls?: string[]; finishReason?: string | null; usage?: UsageStats | null }
interface Session { id: string; title: string; createdAt: number; updatedAt: number; systemPrompt: string; messages: Msg[] }

const KEY = 'exllamawebui.chat.v1'
const CUR_KEY = 'exllamawebui.chat.currentId'
const IMG_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp']
const MAX_IMG = 20 * 1024 * 1024

function loadSessions(): Session[] {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]')
    return Array.isArray(parsed) ? (parsed as Session[]) : []
  } catch { return [] }
}
function newSession(): Session {
  const now = Date.now()
  return { id: crypto.randomUUID(), title: 'New chat', createdAt: now, updatedAt: now, systemPrompt: '', messages: [] }
}

export default function ChatPage() {
  const { isAdmin, modelName, refreshModel } = useApp()
  const [sessions, setSessions] = useState<Session[]>(() => loadSessions())
  const [currentId, setCurrentId] = useState<string>(() => localStorage.getItem(CUR_KEY) ?? '')
  const [draft, setDraft] = useState('')
  const [images, setImages] = useState<string[]>([])
  const [imgError, setImgError] = useState<string | null>(null)
  const [values, setValues] = useState<SamplerValues>({})
  const [rawText, setRawText] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [presets, setPresets] = useState<string[]>([])
  const [preset, setPreset] = useState('')
  const [markdown, setMarkdown] = useState(settings.markdown)
  const [renaming, setRenaming] = useState<string | null>(null)
  const abortRef = useRef<AbortController | null>(null)

  const current = sessions.find((s) => s.id === currentId) ?? sessions[0] ?? null

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify(sessions))
      if (current) localStorage.setItem(CUR_KEY, current.id)
    } catch { /* full/blocked storage: session lives in memory */ }
  }, [sessions, current])

  useEffect(() => {
    void apiJson<SamplerOverrideListResponse>('/v1/sampling/overrides')
      .then((r) => { setPresets(r.presets ?? []); if (r.selected_preset) setPreset(r.selected_preset) })
      .catch(() => {})
  }, [])

  const patchCurrent = (patch: Partial<Session>) => {
    if (!current) return
    setSessions((ss) => ss.map((s) => (s.id === current.id ? { ...s, ...patch, updatedAt: Date.now() } : s)))
  }
  const patchMessages = (msgs: Msg[]) => patchCurrent({ messages: msgs })

  const createChat = () => {
    const s = newSession()
    setSessions((ss) => [s, ...ss])
    setCurrentId(s.id)
    setDraft(''); setImages([]); setError(null)
  }

  const addFiles = async (files: FileList | File[]) => {
    setImgError(null)
    for (const f of Array.from(files)) {
      if (!IMG_TYPES.includes(f.type)) { setImgError(`Rejected ${f.name}: only PNG/JPEG/WebP/GIF/BMP allowed`); continue }
      if (f.size > MAX_IMG) { setImgError(`Rejected ${f.name}: over 20 MB`); continue }
      const { promise, resolve, reject } = Promise.withResolvers<string>()
      const r = new FileReader(); r.onload = () => resolve(String(r.result)); r.onerror = () => reject(r.error); r.readAsDataURL(f)
      const url = await promise
      setImages((v) => [...v, url])
    }
  }

  const send = async () => {
    if (!current || busy || (!draft.trim() && images.length === 0)) return
    setError(null)
    const userMsg: Msg = { role: 'user', content: draft, imageDataUrls: images.length ? [...images] : undefined }
    const historyMsgs: Msg[] = [...current.messages, userMsg]
    const out: ChatMessageIn[] = []
    if (current.systemPrompt.trim()) out.push({ role: 'system', content: current.systemPrompt })
    for (const m of historyMsgs) {
      if (m.imageDataUrls?.length) {
        const parts: ChatMessageIn['content'] = [
          ...(m.content ? [{ type: 'text' as const, text: m.content }] : []),
          ...m.imageDataUrls.map((url) => ({ type: 'image_url' as const, image_url: { url } })),
        ]
        out.push({ role: m.role, content: parts, ...(m.reasoning ? { reasoning_content: m.reasoning } : {}) })
      } else {
        out.push({ role: m.role, content: m.content, ...(m.reasoning ? { reasoning_content: m.reasoning } : {}) })
      }
    }
    // provisional assistant message
    const assistant: Msg = { role: 'assistant', content: '', reasoning: '' }
    patchMessages([...historyMsgs, assistant])
    if (current.title === 'New chat' && draft.trim()) patchCurrent({ title: draft.trim().slice(0, 60) })
    setDraft(''); setImages([]); setBusy(true)
    const ctrl = new AbortController()
    abortRef.current = ctrl
    const updateAssistant = (patch: Partial<Msg>) =>
      setSessions((ss) => ss.map((s) => s.id === current.id ? { ...s, updatedAt: Date.now(), messages: s.messages.map((m, i) => (i === s.messages.length - 1 ? { ...m, ...patch } : m)) } : s))
    try {
      const body: Record<string, unknown> = { messages: out, stream: true, ...samplerParams(values) }
      if (modelName) body.model = modelName
      const res = await api('/v1/chat/completions', { method: 'POST', body, signal: ctrl.signal })
      let content = '', reasoning = ''
      for await (const data of sseData(res)) {
        if (data === '[DONE]') break
        let chunk: ChatStreamChunk
        try { chunk = JSON.parse(data) as ChatStreamChunk } catch { continue }
        const ch = chunk.choices?.[0]
        if (ch?.delta?.reasoning_content) reasoning += ch.delta.reasoning_content
        if (ch?.delta?.reasoning) reasoning += ch.delta.reasoning
        if (ch?.delta?.content) content += ch.delta.content
        updateAssistant({ content, reasoning, finishReason: ch?.finish_reason ?? null, usage: chunk.usage ?? undefined })
      }
    } catch (e) {
      if (ctrl.signal.aborted) {
        updateAssistant({ finishReason: 'abort' })
      } else {
        setError(describeError(e))
        updateAssistant({ finishReason: 'error' })
      }
    } finally {
      setBusy(false)
      abortRef.current = null
    }
  }

  const switchPreset = async () => {
    setError(null)
    try {
      await api('/v1/sampling/override/switch', { method: 'POST', body: { preset: preset || undefined } })
    } catch (e) { setError(describeError(e)) }
  }
  const unloadPreset = async () => {
    setError(null)
    try { await api('/v1/sampling/override/unload', { method: 'POST', body: {} }); announceModelChange() } catch (e) { setError(describeError(e)) }
  }

  return (
    <div className="layout">
      <aside className="sidebar">
        <button className="primary" onClick={createChat}>New chat</button>
        {sessions.map((s) => (
          <div key={s.id} className="row">
            <button className={`grow ${current?.id === s.id ? 'active' : ''}`} onClick={() => setCurrentId(s.id)}>{s.title || 'Untitled'}</button>
            <button title="Rename" onClick={() => setRenaming(s.id)}>✎</button>
            <button title="Delete" onClick={() => { setSessions((ss) => ss.filter((x) => x.id !== s.id)); if (currentId === s.id) setCurrentId('') }}>×</button>
          </div>
        ))}
        {renaming && current && (
          <label>Rename <input autoFocus value={current.title} onChange={(e) => patchCurrent({ title: e.target.value })} onBlur={() => setRenaming(null)} /></label>
        )}
      </aside>
      <section className="maincol">
        {!current && <p className="hint">Create a chat to start. Sessions are stored only in this browser.</p>}
        {current && (
          <>
            <label>System prompt <input value={current.systemPrompt} onChange={(e) => patchCurrent({ systemPrompt: e.target.value })} placeholder="(optional)" /></label>
            {!modelName && <div className="banner warn">No model loaded — <Link to="/status">load a model on the Status page</Link>.</div>}
            {error && <div className="banner error">{error}</div>}
            {current.messages.map((m, i) => (
              <article key={i} className="msg">
                <div className="role">{m.role}{m.finishReason ? ` · ${m.finishReason}` : ''}</div>
                {m.imageDataUrls?.map((u, j) => <img key={j} src={u} alt="attachment" />)}
                {m.reasoning && <details className="reasoning" open><summary>Reasoning</summary><pre>{m.reasoning}</pre></details>}
                {markdown ? (
                  <div className="md"><ReactMarkdown remarkPlugins={[remarkGfm, remarkMath]} rehypePlugins={[rehypeKatex, rehypeHighlight]}>{m.content}</ReactMarkdown></div>
                ) : <pre>{m.content}</pre>}
                {m.usage && <div className="hint">prompt {m.usage.prompt_tokens ?? '?'} · completion {m.usage.completion_tokens ?? '?'} · total {m.usage.total_tokens ?? '?'}</div>}
              </article>
            ))}
            {imgError && <div className="error-text">{imgError}</div>}
            <div className="composer" onPaste={(e) => { if (e.clipboardData.files.length) void addFiles(e.clipboardData.files) }}
              onDragOver={(e) => e.preventDefault()} onDrop={(e) => { e.preventDefault(); void addFiles(e.dataTransfer.files) }}>
              <textarea value={draft} disabled={busy} placeholder="Message (Ctrl+Enter to send; paste/drop images here)"
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter' && e.ctrlKey) void send() }} />
              <div className="row">
                <label style={{ flexDirection: 'row' }}>Attach <input type="file" accept="image/png,image/jpeg,image/webp,image/gif,image/bmp" multiple onChange={(e) => { if (e.target.files) void addFiles(e.target.files) }} /></label>
                {busy ? <button onClick={() => abortRef.current?.abort()}>Stop</button> : <button className="primary" onClick={() => void send()} disabled={!draft.trim() && !images.length}>Send</button>}
                <label style={{ flexDirection: 'row' }}><input type="checkbox" checked={markdown} onChange={(e) => { setMarkdown(e.target.checked); updateSettings({ markdown: e.target.checked }) }} /> Markdown</label>
                <button onClick={() => void refreshModel()}>Refresh model</button>
              </div>
              {images.length > 0 && <div className="row">{images.map((u, j) => <span key={j}><img src={u} alt="" style={{ height: 48 }} /> <button className="mini" onClick={() => setImages(images.filter((_, x) => x !== j))}>×</button></span>)}</div>}
            </div>
            <SamplerPanel mode="chat" values={values} onChange={setValues} rawText={rawText} onRawText={(k, v) => setRawText((r) => ({ ...r, [k]: v }))} />
            <div className="panel">
              <h3>Sampler override preset</h3>
              <div className="row">
                <select value={preset} onChange={(e) => setPreset(e.target.value)} disabled={!isAdmin} title={isAdmin ? '' : ADMIN_HINT}>
                  <option value="">— none —</option>
                  {presets.map((p) => <option key={p} value={p}>{p}</option>)}
                </select>
                <button disabled={!isAdmin} title={isAdmin ? '' : ADMIN_HINT} onClick={() => void switchPreset()}>Switch</button>
                <button disabled={!isAdmin} title={isAdmin ? '' : ADMIN_HINT} onClick={() => void unloadPreset()}>Unload</button>
                {!isAdmin && <span className="hint">{ADMIN_HINT}</span>}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  )
}
