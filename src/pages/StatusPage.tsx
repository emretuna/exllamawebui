import { useCallback, useEffect, useRef, useState } from 'react'
import { api, apiJson, describeError, sseData } from '../api/client'
import type {
  LoadOptionField, LoadOptionsSchemaResponse, ModelCard, ModelList, ModelLoadConfigResponse,
  ModelPropsResponse, StatusJob, StatusJobText, StatusResponse,
} from '../api/types'
import { useApp, ADMIN_HINT } from '../appContext'
import { announceModelChange } from '../settings'

const STAR_KEY = 'exllamawebui.status.starred'

function loadStarred(): string[] {
  try { const p: unknown = JSON.parse(localStorage.getItem(STAR_KEY) ?? '[]'); return Array.isArray(p) ? p.filter((x): x is string => typeof x === 'string') : [] } catch { return [] }
}

export default function StatusPage() {
  const { isAdmin, refreshModel } = useApp()
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [series, setSeries] = useState<{ t: number; gen: number; pre: number }[]>([])
  const [models, setModels] = useState<string[]>([])
  const [drafts, setDrafts] = useState<string[]>([])
  const [filter, setFilter] = useState('')
  const [selected, setSelected] = useState('')
  const [starred, setStarred] = useState<string[]>(loadStarred)
  const [current, setCurrent] = useState<ModelCard | null>(null)
  const [props, setProps] = useState<ModelPropsResponse | null>(null)
  const [schema, setSchema] = useState<LoadOptionsSchemaResponse | null>(null)
  const [loadConfig, setLoadConfig] = useState<ModelLoadConfigResponse | null>(null)
  const [form, setForm] = useState<Record<string, unknown>>({})
  const [rawForm, setRawForm] = useState<Record<string, string>>({})
  const [draftSel, setDraftSel] = useState('')
  const [progress, setProgress] = useState<string[]>([])
  const [loading, setLoading] = useState(false)
  const [yaml, setYaml] = useState('')
  const [yamlParsed, setYamlParsed] = useState<Record<string, unknown> | null>(null)
  const [yamlError, setYamlError] = useState<string | null>(null)
  const [inspector, setInspector] = useState<{ id: string; text: string; prompt: string | null; finished: boolean } | null>(null)
  const inspOffset = useRef(0)

  const fetchStatus = useCallback(async () => {
    try {
      const s = await apiJson<StatusResponse>('/v1/status')
      setStatus(s)
      setError(null)
      setSeries((prev) => [...prev.slice(-60), { t: Date.now(), gen: s.generated_tokens, pre: s.prefilled_tokens }])
    } catch (e) { setError(describeError(e)) }
  }, [])

  const fetchLists = useCallback(async () => {
    try {
      const [m, d] = await Promise.all([
        apiJson<ModelList>('/v1/model/list'),
        apiJson<ModelList>('/v1/model/draft/list').catch(() => ({ data: [] as ModelCard[] })),
      ])
      setModels(m.data.map((x) => x.id))
      setDrafts(d.data.map((x) => x.id))
    } catch (e) { setError(describeError(e)) }
    try { setCurrent(await apiJson<ModelCard>('/v1/model')) } catch { setCurrent(null) }
    try { setProps(await apiJson<ModelPropsResponse>('/props')) } catch { setProps(null) }
  }, [])

  useEffect(() => {
    void fetchStatus(); void fetchLists()
    const id = setInterval(() => { if (!document.hidden) void fetchStatus() }, 1000)
    return () => clearInterval(id)
  }, [fetchStatus, fetchLists])

  useEffect(() => {
    if (!isAdmin) return
    void apiJson<LoadOptionsSchemaResponse>('/v1/model/load_options').then(setSchema).catch((e) => setError(describeError(e)))
  }, [isAdmin])

  const selectModel = async (name: string) => {
    setSelected(name)
    setForm({}); setRawForm({}); setLoadConfig(null)
    if (!name || !isAdmin) return
    try {
      const cfg = await apiJson<ModelLoadConfigResponse>(`/v1/model/load_config?model_name=${encodeURIComponent(name)}`)
      setLoadConfig(cfg)
      const flat: Record<string, unknown> = {}
      const raw: Record<string, string> = {}
      for (const [k, v] of Object.entries(cfg.settings)) {
        if (k === 'draft_model' && v && typeof v === 'object') {
          for (const [dk, dv] of Object.entries(v as Record<string, unknown>)) flat[`draft_model.${dk}`] = dv
        } else flat[k] = v
      }
      for (const g of schema?.groups ?? []) for (const f of g.fields) {
        const key = g.section === 'draft_model' ? `draft_model.${f.name}` : f.name
        const v = flat[key]
        if (v !== undefined && (f.type === 'list' || f.type === 'json')) raw[key] = typeof v === 'string' ? v : JSON.stringify(v)
      }
      setForm(flat); setRawForm(raw)
      setYaml(cfg.yaml ?? '')
    } catch (e) { setError(describeError(e)) }
  }

  const buildOptions = (): Record<string, unknown> => {
    const out: Record<string, unknown> = {}
    const draft: Record<string, unknown> = {}
    for (const g of schema?.groups ?? []) {
      for (const f of g.fields) {
        const key = g.section === 'draft_model' ? `draft_model.${f.name}` : f.name
        let v: unknown = form[key]
        if (v === undefined && rawForm[key] !== undefined) {
          const raw = rawForm[key]
          if (raw.trim() === '') continue
          if (f.type === 'list') { v = raw.split(',').map((s) => Number(s.trim())).filter((n) => !Number.isNaN(n)) }
          else if (f.type === 'json') v = JSON.parse(raw) as unknown
          else v = raw
        }
        if (v === undefined || v === '') continue
        if (g.section === 'draft_model') draft[f.name] = v
        else out[f.name] = v
      }
    }
    // fields not in schema groups shown in config (e.g. backend) keep inherited values
    if (loadConfig) {
      for (const [k, v] of Object.entries(loadConfig.settings)) {
        if (k !== 'draft_model' && !(k in out)) out[k] = v
      }
    }
    if (draftSel) draft.draft_model_name = draftSel
    if (Object.keys(draft).length) out.draft_model = draft
    return out
  }

  const doLoad = async () => {
    setError(null); setProgress([]); setLoading(true)
    try {
      const body = { model_name: selected, ...buildOptions() }
      const res = await api('/v1/model/load', { method: 'POST', body })
      const lines: string[] = []
      for await (const data of sseData(res)) {
        lines.push(data)
        setProgress([...lines])
      }
      announceModelChange()
      await fetchLists(); await refreshModel()
    } catch (e) { setError(describeError(e)) } finally { setLoading(false) }
  }

  const doUnload = async () => {
    setError(null)
    try { await api('/v1/model/unload', { method: 'POST', body: {} }); announceModelChange(); await fetchLists(); await refreshModel() }
    catch (e) { setError(describeError(e)) }
  }

  const doSave = async () => {
    setError(null)
    try {
      const settingsObj = buildOptions()
      const r = await apiJson<{ model_name: string; saved: Record<string, unknown>; backup?: string | null; removed?: boolean }>('/v1/model/load_config/save', { method: 'POST', body: { model_name: selected, settings: settingsObj } })
      setProgress([`Saved load config for ${r.model_name}${r.backup ? ` (backup ${r.backup})` : ''}`])
    } catch (e) { setError(describeError(e)) }
  }

  const parseYaml = async () => {
    setYamlError(null); setYamlParsed(null)
    try {
      const r = await apiJson<{ settings: Record<string, unknown> }>('/v1/model/load_config/parse', { method: 'POST', body: { yaml } })
      setYamlParsed(r.settings)
    } catch (e) { setYamlError(describeError(e)) }
  }
  const saveYaml = async () => {
    if (!yamlParsed) return
    setError(null)
    try {
      await api('/v1/model/load_config/save', { method: 'POST', body: { model_name: selected, yaml } })
      setProgress([`Saved YAML load config for ${selected}`])
    } catch (e) { setError(describeError(e)) }
  }

  const openInspector = (job: StatusJob) => {
    inspOffset.current = 0
    setInspector({ id: job.request_id, text: '', prompt: null, finished: false })
  }
  useEffect(() => {
    if (!inspector || inspector.finished) return
    const id = setInterval(async () => {
      try {
        const wantPrompt = inspector.prompt === null
        const r = await apiJson<StatusJobText>(`/v1/status/jobs/${encodeURIComponent(inspector.id)}?offset=${inspOffset.current}${wantPrompt ? '&prompt=true' : ''}`)
        inspOffset.current = r.offset
        setInspector((cur) => cur && ({ id: cur.id, text: cur.text ? cur.text + r.text : r.text, prompt: r.prompt ?? cur.prompt, finished: r.finished }))
      } catch { /* keep last */ }
    }, 800)
    return () => clearInterval(id)
  }, [inspector?.id, inspector?.finished, inspector?.prompt]) // eslint-disable-line react-hooks/exhaustive-deps

  const cancelJob = async (id: string) => {
    try { await api(`/v1/status/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST', body: {} }); void fetchStatus() }
    catch (e) { setError(describeError(e)) }
  }

  const toggleStar = (name: string) => {
    const next = starred.includes(name) ? starred.filter((s) => s !== name) : [...starred, name]
    setStarred(next)
    try { localStorage.setItem(STAR_KEY, JSON.stringify(next)) } catch { /* ignore */ }
  }

  const filtered = models.filter((m) => m.toLowerCase().includes(filter.toLowerCase()))
  const sorted = [...filtered].sort((a, b) => Number(starred.includes(b)) - Number(starred.includes(a)))
  const rates = series.slice(1).map((s, i) => {
    const dt = (s.t - series[i].t) / 1000
    return dt > 0 ? (s.gen - series[i].gen) / dt : 0
  })
  const lastRate = rates.length ? rates[rates.length - 1].toFixed(1) : '0.0'

  return (
    <div className="maincol">
      <h1>Status</h1>
      {error && <div className="banner error">{error}</div>}
      {status && (
        <div className="panel">
          <div className="row">
            <span>Model: <strong>{status.model ?? current?.id ?? 'none'}</strong></span>
            <span>Completed: {status.completed}</span>
            <span>Generated tokens: {status.generated_tokens}</span>
            <span>Prefilled: {status.prefilled_tokens}</span>
            <span>Rate (last sample): {lastRate} tok/s</span>
          </div>
          {rates.length > 1 && <p className="hint">tok/s samples: {rates.slice(-20).map((r) => r.toFixed(0)).join(', ')}</p>}
          {status.backend != null && <p className="hint">Backend: {JSON.stringify(status.backend)}</p>}
          {status.cache && (
            <table className="kv"><tbody>{Object.entries(status.cache).map(([k, v]) => <tr key={k}><td>{k}</td><td>{JSON.stringify(v)}</td></tr>)}</tbody></table>
          )}
          <h3>Jobs in progress</h3>
          {status.jobs.length === 0 && <p className="hint">None</p>}
          <table className="kv"><thead><tr><th>Label</th><th>Stage</th><th>Gen tokens</th><th>tok/s</th><th>Duration</th><th></th></tr></thead>
            <tbody>{status.jobs.map((j) => (
              <tr key={j.request_id}><td className="problem-job" onClick={() => openInspector(j)}>{j.label}</td><td>{j.stage}</td><td>{j.gen_tokens}</td><td>{j.tokens_per_second?.toFixed(1) ?? '—'}</td><td>{j.duration.toFixed(1)}s</td>
                <td>{isAdmin && j.can_cancel && <button onClick={() => void cancelJob(j.request_id)}>Cancel</button>}</td></tr>
            ))}</tbody></table>
          <h3>Recent</h3>
          <table className="kv"><thead><tr><th>Label</th><th>Stage</th><th>Gen</th><th>Finish</th><th></th></tr></thead>
            <tbody>{status.recent.map((j) => (
              <tr key={j.request_id}><td className="problem-job" onClick={() => openInspector(j)}>{j.label}</td><td>{j.stage}</td><td>{j.gen_tokens}</td><td>{j.finish_reason ?? ''}</td><td></td></tr>
            ))}</tbody></table>
        </div>
      )}
      {inspector && (
        <div className="panel">
          <h3>Job {inspector.id} <button onClick={() => setInspector(null)}>Close</button></h3>
          {inspector.prompt != null && <><h4>Prompt</h4><pre className="json">{inspector.prompt}</pre></>}
          <h4>Generated text</h4><pre className="json">{inspector.text || '(empty)'}</pre>
          {inspector.finished && <p className="hint">Finished</p>}
        </div>
      )}
      {!isAdmin ? (
        <div className="panel">Admin key required to load models.</div>
      ) : (
        <div className="panel">
          <h2>Model</h2>
          <p>Current: <strong>{current?.id ?? 'none loaded'}</strong>{props?.model_path ? <> · path: {props.model_path}</> : null}</p>
          <div className="row">
            <input placeholder="Filter / type a path…" value={filter} onChange={(e) => { setFilter(e.target.value); setSelected(e.target.value) }} />
            <button onClick={() => void fetchLists()}>Refresh list</button>
            <button disabled={!current} onClick={() => void doUnload()}>Unload</button>
          </div>
          <div className="row" style={{ flexDirection: 'column', alignItems: 'stretch', maxHeight: 220, overflow: 'auto' }}>
            {sorted.map((m) => (
              <div key={m} className="row">
                <button className="mini" title="Star" onClick={() => toggleStar(m)}>{starred.includes(m) ? '★' : '☆'}</button>
                <button style={{ textAlign: 'left' }} className={selected === m ? 'grow' : 'grow'} onClick={() => { setFilter(m); void selectModel(m) }}>{m}</button>
                {current?.id === m && <span className="badge">loaded</span>}
              </div>
            ))}
            {sorted.length === 0 && <p className="hint">No models match (a typed path can still be loaded).</p>}
          </div>
          <label>Draft model (optional)
            <select value={draftSel} onChange={(e) => setDraftSel(e.target.value)}>
              <option value="">— none —</option>
              {drafts.map((d) => <option key={d} value={d}>{d}</option>)}
            </select>
          </label>
          {schema && (
            <div>
              {schema.groups.map((g) => (
                <details key={g.name} open className="sampler-group">
                  <summary>{g.name}{g.section === 'draft_model' ? ' (draft)' : ''}</summary>
                  {g.fields.map((f) => (
                    <LoadField key={`${g.section}.${f.name}`} section={g.section} field={f} loadConfig={loadConfig}
                      value={form[g.section === 'draft_model' ? `draft_model.${f.name}` : f.name]}
                      raw={rawForm[g.section === 'draft_model' ? `draft_model.${f.name}` : f.name]}
                      onValue={(v) => setForm((prev) => { const n = { ...prev }; const k = g.section === 'draft_model' ? `draft_model.${f.name}` : f.name; if (v === undefined) delete n[k]; else n[k] = v; return n })}
                      onRaw={(v) => setRawForm((prev) => ({ ...prev, [g.section === 'draft_model' ? `draft_model.${f.name}` : f.name]: v }))} />
                  ))}
                </details>
              ))}
            </div>
          )}
          <div className="row">
            <button className="primary" disabled={loading || !selected} title={isAdmin ? '' : ADMIN_HINT} onClick={() => void doLoad()}>{loading ? 'Loading…' : 'Load'}</button>
            <button disabled={!selected || !loadConfig} onClick={() => void doSave()}>Save load config</button>
          </div>
          {progress.length > 0 && <pre className="json">{progress.join('\n')}</pre>}
          <h3>YAML load config</h3>
          <textarea rows={8} value={yaml} onChange={(e) => { setYaml(e.target.value); setYamlParsed(null) }} placeholder="temperature: 0.7" />
          <div className="row">
            <button onClick={() => void parseYaml()}>Parse</button>
            <button disabled={!yamlParsed || !selected} onClick={() => void saveYaml()} title={yamlParsed ? '' : 'Parse first'}>Save YAML</button>
          </div>
          {yamlError && <div className="error-text">{yamlError}</div>}
          {yamlParsed && <pre className="json">{JSON.stringify(yamlParsed, null, 2)}</pre>}
        </div>
      )}
    </div>
  )
}

function LoadField({ section, field, value, raw, onValue, onRaw, loadConfig }: {
  section: string; field: LoadOptionField; value: unknown; raw?: string
  onValue: (v: unknown) => void; onRaw: (v: string) => void
  loadConfig: ModelLoadConfigResponse | null
}) {
  const key = section === 'draft_model' ? `draft_model.${field.name}` : field.name
  const draftSources = loadConfig?.sources?.['draft_model']
  const source = loadConfig?.sources?.[key] ?? (section === 'draft_model' && draftSources && typeof draftSources === 'object' && field.name in draftSources ? (draftSources as Record<string, unknown>)[field.name] : undefined)
  const isSet = value !== undefined || (raw !== undefined && raw !== '')
  const clear = isSet ? <button type="button" className="mini" onClick={() => { onValue(undefined); onRaw('') }}>×</button> : null
  const label = <span className="sampler-label">{field.name} {clear}{field.description ? <small>{field.description}</small> : null}{source ? <small>source: {String(source)}</small> : null}</span>
  if (field.type === 'bool') {
    return <label className="sampler-row">{label}<select value={isSet ? String(value) : ''} onChange={(e) => onValue(e.target.value === '' ? undefined : e.target.value === 'true')}>
      <option value="">unset (default {String(field.default ?? '')})</option><option value="true">true</option><option value="false">false</option></select></label>
  }
  if (field.type === 'choice') {
    return <label className="sampler-row">{label}
      {field.free ? <input value={isSet ? String(value) : ''} placeholder={`default ${String(field.default ?? '')}`} onChange={(e) => onValue(e.target.value || undefined)} />
      : <select value={isSet ? String(value) : ''} onChange={(e) => onValue(e.target.value || undefined)}><option value="">unset (default {String(field.default ?? '')})</option>{(field.choices ?? []).map((c) => <option key={c} value={c}>{c}</option>)}</select>}
    </label>
  }
  if (field.type === 'number_or_auto') {
    return <label className="sampler-row">{label}<input value={isSet ? String(value) : ''} placeholder={`default ${String(field.default ?? 'auto')}`}
      onChange={(e) => { const v = e.target.value; if (!v) onValue(undefined); else if (v === 'auto') onValue('auto'); else { const n = Number(v); onValue(Number.isNaN(n) ? v : n) } }} /></label>
  }
  if (field.type === 'list' || field.type === 'json') {
    return <label className="sampler-row col">{label}<textarea rows={2} value={raw ?? (isSet ? JSON.stringify(value) : '')} placeholder={field.type === 'list' ? 'comma-separated numbers' : 'JSON'}
      onChange={(e) => { onRaw(e.target.value); onValue(undefined) }} /></label>
  }
  if (field.type === 'int' || field.type === 'float') {
    return <label className="sampler-row">{label}<input type="number" min={field.min ?? undefined} max={field.max ?? undefined} step={field.step ?? (field.type === 'int' ? 1 : 'any')}
      placeholder={`default ${String(field.default ?? '')}`} value={isSet ? String(value) : ''} onChange={(e) => onValue(e.target.value === '' ? undefined : Number(e.target.value))} /></label>
  }
  return <label className="sampler-row">{label}<input value={isSet ? String(value) : ''} placeholder={`default ${String(field.default ?? '')}`} onChange={(e) => onValue(e.target.value || undefined)} /></label>
}
