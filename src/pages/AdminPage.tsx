import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, apiJson, apiText, describeError } from '../api/client'
import type {
  DecisionQuestion, DecisionResponse, DownloadResponse, EmbeddingsResponse, HealthCheckResponse,
  LoraCard, LoraList, ModelCard, ModelList, SystemOneResponse, TemplateList, TokenDecodeResponse, TokenEncodeResponse,
} from '../api/types'
import { useApp, ADMIN_HINT } from '../appContext'
import KoboldPanel from '../components/KoboldPanel'
import compat from '../../compat.json'
import { settings } from '../settings'

const PINNED = (compat as { tabbyapi?: { commit?: string } }).tabbyapi?.commit ?? 'unknown'

function useFetch<T>(path: string, enabled = true) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(enabled)
  const refresh = useCallback(async () => {
    if (!enabled) return
    setLoading(true)
    try { setData(await apiJson<T>(path)); setError(null) } catch (e) { setError(describeError(e)) } finally { setLoading(false) }
  }, [path, enabled])
  useEffect(() => { void refresh() }, [refresh])
  return { data, error, loading, refresh }
}

export default function AdminPage() {
  const { isAdmin, permission, health } = useApp()
  const gate = { disabled: !isAdmin, title: isAdmin ? '' : ADMIN_HINT }
  const serviceInfo = useFetch<Record<string, unknown>>('/.well-known/serviceinfo')
  const healthFetch = useFetch<HealthCheckResponse>('/health')

  // LoRA
  const loras = useFetch<LoraList>('/v1/loras')
  const activeLoras = useFetch<LoraList>('/v1/lora')
  const [loraSel, setLoraSel] = useState<Record<string, string>>({})
  const [loraMsg, setLoraMsg] = useState<string | null>(null)
  // Templates
  const templates = useFetch<TemplateList>('/v1/templates')
  const [tplMsg, setTplMsg] = useState<string | null>(null)
  const [applySys, setApplySys] = useState('')
  const [applyUser, setApplyUser] = useState('')
  const [applyVars, setApplyVars] = useState('')
  const [applyOut, setApplyOut] = useState('')
  const [applyErr, setApplyErr] = useState<string | null>(null)
  // Tokens
  const [encText, setEncText] = useState('')
  const [encSpecial, setEncSpecial] = useState(true)
  const [encBos, setEncBos] = useState(true)
  const [decSpecial, setDecSpecial] = useState(true)
  const [encOut, setEncOut] = useState<TokenEncodeResponse | null>(null)
  const [decIds, setDecIds] = useState('')
  const [decodeOut, setDecodeOut] = useState('')
  const [tokErr, setTokErr] = useState<string | null>(null)
  // Embeddings
  const embList = useFetch<ModelList>('/v1/model/embedding/list')
  const embCurrent = useFetch<ModelCard>('/v1/model/embedding')
  const [embSel, setEmbSel] = useState('')
  const [embInput, setEmbInput] = useState('')
  const [embOut, setEmbOut] = useState<EmbeddingsResponse | null>(null)
  const [embErr, setEmbErr] = useState<string | null>(null)
  // Download
  const [dl, setDl] = useState({ repo_id: '', repo_type: 'model', folder_name: '', revision: '', token: '', include: '*', exclude: '' })
  const [dlOut, setDlOut] = useState<string | null>(null)
  const [dlErr, setDlErr] = useState<string | null>(null)
  // Decisions
  const [decInput, setDecInput] = useState('')
  const [questions, setQuestions] = useState<DecisionQuestion[]>([{ type: 'predicate', instructions: 'Is the sky blue?' }])
  const [decOut, setDecOut] = useState<DecisionResponse | null>(null)
  const [decErr, setDecErr] = useState<string | null>(null)
  // SystemOne
  const [soState, setSoState] = useState('')
  const [soInstr, setSoInstr] = useState('')
  const [soQs, setSoQs] = useState<{ name: string; type: string; instructions: string; criteria: string }[]>([{ name: 'q1', type: 'choice', instructions: '', criteria: '{"yes": "Yes", "no": "No"}' }])
  const [soOut, setSoOut] = useState<SystemOneResponse | null>(null)
  const [soErr, setSoErr] = useState<string | null>(null)
  // Metrics
  const [metrics, setMetrics] = useState('')
  const [metricsErr, setMetricsErr] = useState<string | null>(null)

  const loadLoras = async () => {
    setLoraMsg(null)
    try {
      const chosen = Object.entries(loraSel).filter(([, v]) => v !== '').map(([name, v]) => ({ name, scaling: Number(v) || 1 }))
      const r = await apiJson<{ success: string[]; failure: string[] }>('/v1/lora/load', { method: 'POST', body: { loras: chosen, skip_queue: false } })
      setLoraMsg(`success: ${r.success.join(', ') || '(none)'} · failure: ${r.failure.join(', ') || '(none)'}`)
      void activeLoras.refresh()
    } catch (e) { setLoraMsg(describeError(e)) }
  }
  const applyTemplate = async () => {
    setApplyErr(null); setApplyOut('')
    const body: Record<string, unknown> = { messages: [{ role: 'system', content: applySys }, { role: 'user', content: applyUser }] }
    if (applyVars.trim()) {
      try { body.template_vars = JSON.parse(applyVars) as unknown } catch (e) { setApplyErr(`Invalid template_vars JSON: ${e instanceof Error ? e.message : e}`); return }
    }
    try { const r = await apiJson<{ prompt: string }>('/v1/apply-template', { method: 'POST', body }); setApplyOut(r.prompt) }
    catch (e) { setApplyErr(describeError(e)) }
  }
  const encode = async () => {
    setTokErr(null)
    try { setEncOut(await apiJson<TokenEncodeResponse>('/v1/token/encode', { method: 'POST', body: { text: encText, add_bos_token: encBos, encode_special_tokens: encSpecial, decode_special_tokens: decSpecial } })) }
    catch (e) { setTokErr(describeError(e)) }
  }
  const decode = async () => {
    setTokErr(null)
    const ids = decIds.split(/[\s,]+/).filter(Boolean).map(Number)
    if (ids.length === 0 || ids.some((n) => !Number.isInteger(n))) { setTokErr('Enter comma/space-separated integer token ids'); return }
    try { const r = await apiJson<TokenDecodeResponse>('/v1/token/decode', { method: 'POST', body: { tokens: ids, add_bos_token: encBos, encode_special_tokens: encSpecial, decode_special_tokens: decSpecial } }); setDecodeOut(r.text) }
    catch (e) { setTokErr(describeError(e)) }
  }
  const loadEmb = async () => {
    setEmbErr(null)
    try { await api('/v1/model/embedding/load', { method: 'POST', body: { embedding_model_name: embSel } }); void embCurrent.refresh() }
    catch (e) { setEmbErr(describeError(e)) }
  }
  const testEmb = async () => {
    setEmbErr(null); setEmbOut(null)
    try { setEmbOut(await apiJson<EmbeddingsResponse>('/v1/embeddings', { method: 'POST', body: { input: embInput.split('\n').filter((l) => l.length > 0), encoding_format: 'float' } })) }
    catch (e) { setEmbErr(describeError(e)) }
  }
  const submitDownload = async () => {
    setDlErr(null); setDlOut(null)
    if (!window.confirm(`Download ${dl.repo_id} from Hugging Face? This uses network and disk.`)) return
    try {
      const body: Record<string, unknown> = { repo_id: dl.repo_id, repo_type: dl.repo_type || 'model', include: dl.include.split(',').map((s) => s.trim()).filter(Boolean) }
      if (dl.folder_name) body.folder_name = dl.folder_name
      if (dl.revision) body.revision = dl.revision
      if (dl.token) body.token = dl.token
      const ex = dl.exclude.split(',').map((s) => s.trim()).filter(Boolean)
      if (ex.length) body.exclude = ex
      const r = await apiJson<DownloadResponse>('/v1/download', { method: 'POST', body })
      setDlOut(r.download_path)
    } catch (e) { setDlErr(describeError(e)) }
  }
  const submitDecisions = async () => {
    setDecErr(null); setDecOut(null)
    for (const q of questions) {
      if (q.type === 'choice' && q.choices.length < 2) { setDecErr('Choice questions need at least 2 choices'); return }
      if (q.type === 'score' && (q.levels.length < 2 || q.levels.length > 10)) { setDecErr('Score questions need 2–10 levels'); return }
    }
    if (questions.length < 1) { setDecErr('Add at least one question'); return }
    try { setDecOut(await apiJson<DecisionResponse>('/v1/decisions', { method: 'POST', body: { input: decInput, questions } })) }
    catch (e) { setDecErr(describeError(e)) }
  }
  const submitSystemOne = async () => {
    setSoErr(null); setSoOut(null)
    const qs: Record<string, unknown> = {}
    for (const q of soQs) {
      if (!q.name.trim()) { setSoErr('Every SystemOne question needs a name'); return }
      let criteria: unknown
      if (q.criteria.trim()) { try { criteria = JSON.parse(q.criteria) as unknown } catch { setSoErr(`Invalid criteria JSON for ${q.name}`); return } }
      qs[q.name] = { type: q.type, instructions: q.instructions, ...(criteria !== undefined ? { criteria } : {}) }
    }
    try {
      const body: Record<string, unknown> = { state: soState, questions: qs }
      if (soInstr.trim()) body.instructions = soInstr
      setSoOut(await apiJson<SystemOneResponse>('/v1/systemone', { method: 'POST', body }))
    } catch (e) { setSoErr(describeError(e)) }
  }
  const fetchMetrics = async () => {
    setMetricsErr(null)
    try { setMetrics(await apiText('/metrics')) }
    catch (e) { setMetrics(''); setMetricsErr(`${describeError(e)}\nHint: enable enable_metrics: true under network in TabbyAPI config.yml and restart.`) }
  }

  return (
    <div className="maincol">
      <h1>Admin</h1>
      {!isAdmin && <p className="hint">Admin key required for admin actions. Your permission: {permission ?? '…'} — list endpoints show only loaded objects for api keys.</p>}

      <section className="panel">
        <h2>Connection &amp; health <button onClick={() => { void serviceInfo.refresh(); void healthFetch.refresh() }}>Refresh</button></h2>
        <p>Pinned backend commit <code>{PINNED.slice(0, 12)}</code> ({PINNED}) · running backend commit unknown (serviceinfo carries no commit) · permission: {permission ?? '…'}</p>
        <p>API reference: <a href="https://theroyallab.github.io/tabbyAPI/" target="_blank" rel="noreferrer">theroyallab.github.io/tabbyAPI</a> · <a href={apiHref('/openapi.json')} target="_blank" rel="noreferrer">/openapi.json</a> · <a href={apiHref('/redoc')} target="_blank" rel="noreferrer">/redoc</a></p>
        {(healthFetch.data ?? health) && <p>Health: {JSON.stringify(healthFetch.data ?? health)}</p>}
        {serviceInfo.error && <div className="error-text">{serviceInfo.error}</div>}
        {serviceInfo.data && <pre className="json">{JSON.stringify(serviceInfo.data, null, 2)}</pre>}
      </section>

      <section className="panel">
        <h2>LoRA <button onClick={() => { void loras.refresh(); void activeLoras.refresh() }}>Refresh</button></h2>
        {loras.loading && <p>Loading…</p>}{loras.error && <div className="error-text">{loras.error}</div>}
        {activeLoras.data && activeLoras.data.data.length > 0 && <p>Active: {activeLoras.data.data.map((l: LoraCard) => `${l.id} (×${l.scaling ?? 1})`).join(', ')}</p>}
        {loras.data?.data.map((l) => (
          <div key={l.id} className="row">
            <span className="grow">{l.id}</span>
            <input type="number" step="0.1" placeholder="scaling" style={{ width: 110 }} value={loraSel[l.id] ?? ''} onChange={(e) => setLoraSel((s) => ({ ...s, [l.id]: e.target.value }))} />
            <label style={{ flexDirection: 'row' }}><input type="checkbox" checked={loraSel[l.id] !== undefined && loraSel[l.id] !== ''} onChange={(e) => setLoraSel((s) => ({ ...s, [l.id]: e.target.checked ? '1' : '' }))} /> load</label>
          </div>
        ))}
        {loras.data && loras.data.data.length === 0 && <p className="hint">No LoRAs listed.</p>}
        <div className="row">
          <button {...gate} onClick={() => void loadLoras()}>Load selected</button>
          <button {...gate} onClick={async () => { try { await api('/v1/lora/unload', { method: 'POST', body: {} }); void activeLoras.refresh() } catch (e) { setLoraMsg(describeError(e)) } }}>Unload all</button>
        </div>
        {loraMsg && <p>{loraMsg}</p>}
      </section>

      <section className="panel">
        <h2>Templates <button onClick={() => void templates.refresh()}>Refresh</button></h2>
        {templates.error && <div className="error-text">{templates.error}</div>}
        <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch' }}>
          {templates.data?.data.map((t) => (
            <div key={t} className="row"><span className="grow">{t}</span>
              <button {...gate} onClick={async () => { try { await api('/v1/template/switch', { method: 'POST', body: { prompt_template_name: t } }); setTplMsg(`Switched to ${t}`) } catch (e) { setTplMsg(describeError(e)) } }}>Switch</button></div>
          ))}
        </div>
        <button {...gate} onClick={async () => { try { await api('/v1/template/unload', { method: 'POST', body: {} }); setTplMsg('Template unloaded') } catch (e) { setTplMsg(describeError(e)) } }}>Unload template</button>
        {tplMsg && <p>{tplMsg}</p>}
        <h3>Apply-template preview</h3>
        <label>System <input value={applySys} onChange={(e) => setApplySys(e.target.value)} /></label>
        <label>User <input value={applyUser} onChange={(e) => setApplyUser(e.target.value)} /></label>
        <label>Template vars (JSON, optional) <textarea rows={2} value={applyVars} onChange={(e) => setApplyVars(e.target.value)} /></label>
        <button onClick={() => void applyTemplate()}>Preview</button>
        {applyErr && <div className="error-text">{applyErr}</div>}
        {applyOut && <pre className="json">{applyOut}</pre>}
      </section>

      <section className="panel">
        <h2>Tokens</h2>
        {tokErr && <div className="error-text">{tokErr}</div>}
        <label>Encode text <textarea rows={3} value={encText} onChange={(e) => setEncText(e.target.value)} /></label>
        <div className="row">
          <label style={{ flexDirection: 'row' }}><input type="checkbox" checked={encBos} onChange={(e) => setEncBos(e.target.checked)} /> add_bos_token</label>
          <label style={{ flexDirection: 'row' }}><input type="checkbox" checked={encSpecial} onChange={(e) => setEncSpecial(e.target.checked)} /> encode_special_tokens</label>
          <label style={{ flexDirection: 'row' }}><input type="checkbox" checked={decSpecial} onChange={(e) => setDecSpecial(e.target.checked)} /> decode_special_tokens</label>
        </div>
        <button onClick={() => void encode()}>Encode</button>
        {encOut && <p>Length: {encOut.length}<br /><code>{encOut.tokens.join(', ')}</code></p>}
        <label>Decode token ids (comma/space separated) <input value={decIds} onChange={(e) => setDecIds(e.target.value)} /></label>
        <button onClick={() => void decode()}>Decode</button>
        {decodeOut && <pre className="json">{decodeOut}</pre>}
      </section>

      <section className="panel">
        <h2>Embeddings <button onClick={() => { void embList.refresh(); void embCurrent.refresh() }}>Refresh</button></h2>
        <p>Loaded: {embCurrent.data?.id ?? '(none)'} {permission === 'api' ? <span className="hint">(api keys see only the loaded embedding model when listed)</span> : null}</p>
        {embErr && <div className="error-text">{embErr}</div>}
        <div className="row">
          <select value={embSel} onChange={(e) => setEmbSel(e.target.value)}>
            <option value="">— pick model —</option>
            {embList.data?.data.map((m) => <option key={m.id} value={m.id}>{m.id}</option>)}
          </select>
          <button {...gate} disabled={!isAdmin || !embSel} onClick={() => void loadEmb()}>Load embedding model</button>
          <button {...gate} onClick={async () => { try { await api('/v1/model/embedding/unload', { method: 'POST', body: {} }); void embCurrent.refresh() } catch (e) { setEmbErr(describeError(e)) } }}>Unload</button>
        </div>
        <label>Tester input (one text per line) <textarea rows={3} value={embInput} onChange={(e) => setEmbInput(e.target.value)} /></label>
        <button onClick={() => void testEmb()}>Embed</button>
        {embOut && (
          <><table className="kv"><thead><tr><th>#</th><th>Dim</th><th>First 5 values</th></tr></thead><tbody>
            {embOut.data.map((d, i) => <tr key={i}><td>{i}</td><td>{Array.isArray(d.embedding) ? d.embedding.length : 'base64'}</td><td>{Array.isArray(d.embedding) ? d.embedding.slice(0, 5).map((n) => n.toFixed(4)).join(', ') : String(d.embedding).slice(0, 60)}</td></tr>)}
          </tbody></table><p className="hint">usage: {JSON.stringify(embOut.usage)}</p></>
        )}
      </section>

      <section className="panel">
        <h2>Download model (admin)</h2>
        {dlErr && <div className="error-text">{dlErr}</div>}
        <label>repo_id (required) <input value={dl.repo_id} onChange={(e) => setDl({ ...dl, repo_id: e.target.value })} placeholder="owner/repo" /></label>
        <label>repo_type <input value={dl.repo_type} onChange={(e) => setDl({ ...dl, repo_type: e.target.value })} /></label>
        <label>folder_name <input value={dl.folder_name} onChange={(e) => setDl({ ...dl, folder_name: e.target.value })} /></label>
        <label>revision <input value={dl.revision} onChange={(e) => setDl({ ...dl, revision: e.target.value })} /></label>
        <label>token <input type="password" value={dl.token} onChange={(e) => setDl({ ...dl, token: e.target.value })} /></label>
        <label>include (comma-separated) <input value={dl.include} onChange={(e) => setDl({ ...dl, include: e.target.value })} /></label>
        <label>exclude (comma-separated) <input value={dl.exclude} onChange={(e) => setDl({ ...dl, exclude: e.target.value })} /></label>
        <button {...gate} disabled={!isAdmin || !dl.repo_id} onClick={() => void submitDownload()}>Download</button>
        {dlOut && <p>Downloaded to <code>{dlOut}</code> — <Link to="/status">open Status</Link> to load it (refresh the model list there).</p>}
      </section>

      <section className="panel">
        <h2>Decisions tester</h2>
        {decErr && <div className="error-text">{decErr}</div>}
        <label>Input <input value={decInput} onChange={(e) => setDecInput(e.target.value)} placeholder="Text the questions are about" /></label>
        {questions.map((q, i) => (
          <div key={i} className="panel" style={{ margin: '8px 0' }}>
            <div className="row">
              <select value={q.type} onChange={(e) => {
                const t = e.target.value as DecisionQuestion['type']
                setQuestions(questions.map((x, xi) => xi === i ? (t === 'predicate' ? { type: 'predicate', instructions: x.instructions, name: x.name } : t === 'choice' ? { type: 'choice', instructions: x.instructions, name: x.name, choices: [{ value: 'yes' }, { value: 'no' }] } : { type: 'score', instructions: x.instructions, name: x.name, levels: [{ label: 'low' }, { label: 'high' }] }) : x))
              }}>
                <option value="predicate">predicate</option><option value="choice">choice</option><option value="score">score</option>
              </select>
              <input placeholder="instructions" className="grow" value={q.instructions} onChange={(e) => setQuestions(questions.map((x, xi) => xi === i ? { ...x, instructions: e.target.value } : x))} />
              <input placeholder="name (optional)" value={q.name ?? ''} onChange={(e) => setQuestions(questions.map((x, xi) => xi === i ? { ...x, name: e.target.value || undefined } : x))} />
              <button className="mini" onClick={() => setQuestions(questions.filter((_, xi) => xi !== i))}>×</button>
            </div>
            {q.type === 'choice' && q.choices.map((c, ci) => (
              <div key={ci} className="row"><input placeholder={`choice ${ci + 1} value`} value={c.value} onChange={(e) => setQuestions(questions.map((x, xi) => (xi === i && x.type === 'choice') ? { ...x, choices: x.choices.map((cc, cci) => cci === ci ? { ...cc, value: e.target.value } : cc) } : x))} />
                <button className="mini" onClick={() => setQuestions(questions.map((x, xi) => (xi === i && x.type === 'choice') ? { ...x, choices: x.choices.filter((_, cci) => cci !== ci) } : x))}>×</button></div>
            ))}
            {q.type === 'choice' && <button className="mini" onClick={() => setQuestions(questions.map((x, xi) => (xi === i && x.type === 'choice') ? { ...x, choices: [...x.choices, { value: `opt${x.choices.length + 1}` }] } : x))}>+ choice</button>}
            {q.type === 'score' && q.levels.map((lv, li) => (
              <div key={li} className="row"><input placeholder={`level ${li + 1} label`} value={lv.label} onChange={(e) => setQuestions(questions.map((x, xi) => (xi === i && x.type === 'score') ? { ...x, levels: x.levels.map((ll, lli) => lli === li ? { label: e.target.value } : ll) } : x))} /></div>
            ))}
            {q.type === 'score' && <button className="mini" onClick={() => setQuestions(questions.map((x, xi) => (xi === i && x.type === 'score' && x.levels.length < 10) ? { ...x, levels: [...x.levels, { label: `level${x.levels.length + 1}` }] } : x))}>+ level</button>}
          </div>
        ))}
        <div className="row">
          <button onClick={() => setQuestions([...questions, { type: 'predicate', instructions: '' }])}>+ question</button>
          <button className="primary" onClick={() => void submitDecisions()}>Run decisions</button>
        </div>
        {decOut && (
          <div>
            {decOut.answers.map((a, i) => (
              <div key={i}>
                {a.type === 'predicate' && <p>Q{i + 1} predicate: <strong>{(a.probability * 100).toFixed(1)}%</strong></p>}
                {a.type === 'choice' && <><p>Q{i + 1} choice: <strong>{String(a.choice)}</strong> (confidence {(a.confidence * 100).toFixed(1)}%)</p>
                  {a.probabilities.map((p, pi) => <div key={pi} className="row"><span style={{ width: 140 }}>{String(p.value)} {(p.probability * 100).toFixed(1)}%</span><div className="bar grow" style={{ width: `${p.probability * 100}%`, maxWidth: 300 }} /></div>)}</>}
                {a.type === 'score' && <p>Q{i + 1} score: <strong>{a.score.toFixed(2)}</strong> (confidence {(a.confidence * 100).toFixed(1)}%)</p>}
              </div>
            ))}
            <p className="hint">usage: {JSON.stringify(decOut.usage)}</p>
          </div>
        )}
      </section>

      <section className="panel">
        <h2>SystemOne tester</h2>
        {soErr && <div className="error-text">{soErr}</div>}
        <label>State <textarea rows={3} value={soState} onChange={(e) => setSoState(e.target.value)} /></label>
        <label>Instructions (optional) <input value={soInstr} onChange={(e) => setSoInstr(e.target.value)} /></label>
        {soQs.map((q, i) => (
          <div key={i} className="row">
            <input placeholder="name" style={{ width: 120 }} value={q.name} onChange={(e) => setSoQs(soQs.map((x, xi) => xi === i ? { ...x, name: e.target.value } : x))} />
            <select value={q.type} onChange={(e) => setSoQs(soQs.map((x, xi) => xi === i ? { ...x, type: e.target.value } : x))}><option>choice</option><option>score</option><option>noul</option></select>
            <input placeholder="instructions" className="grow" value={q.instructions} onChange={(e) => setSoQs(soQs.map((x, xi) => xi === i ? { ...x, instructions: e.target.value } : x))} />
            <input placeholder="criteria JSON" className="grow" value={q.criteria} onChange={(e) => setSoQs(soQs.map((x, xi) => xi === i ? { ...x, criteria: e.target.value } : x))} />
            <button className="mini" onClick={() => setSoQs(soQs.filter((_, xi) => xi !== i))}>×</button>
          </div>
        ))}
        <div className="row">
          <button onClick={() => setSoQs([...soQs, { name: `q${soQs.length + 1}`, type: 'choice', instructions: '', criteria: '{}' }])}>+ question</button>
          <button className="primary" onClick={() => void submitSystemOne()}>Run SystemOne</button>
        </div>
        {soOut && <pre className="json">{JSON.stringify(soOut, null, 2)}</pre>}
      </section>

      <section className="panel">
        <h2>Metrics <button onClick={() => void fetchMetrics()}>Fetch /metrics</button></h2>
        {metricsErr && <div className="error-text">{metricsErr}</div>}
        {metrics && <pre className="json">{metrics}</pre>}
      </section>

      <KoboldPanel />
    </div>
  )
}

function apiHref(path: string): string {
  return settings.baseUrl.replace(/\/+$/, '') + path
}
