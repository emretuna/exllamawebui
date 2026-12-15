import { useCallback, useEffect, useState } from 'react'
import { NavLink, Outlet, useLocation } from 'react-router-dom'
import { apiJson, describeError, isUnauthorized } from '../api/client'
import type { AuthPermissionResponse, HealthCheckResponse, ModelCard } from '../api/types'
import { applyTheme, MODEL_CHANGED_EVENT, settings, subscribeSettings, updateSettings } from '../settings'
import { AppCtx } from '../appContext'

export default function Shell() {
  const [permission, setPermission] = useState<string | null>(null)
  const [modelName, setModelName] = useState<string | null>(null)
  const [health, setHealth] = useState<HealthCheckResponse | null>(null)
  const [connError, setConnError] = useState<string | null>(null)
  const [showConn, setShowConn] = useState(false)
  const [draftBase, setDraftBase] = useState(settings.baseUrl)
  const [draftKey, setDraftKey] = useState(settings.apiKey)
  const location = useLocation()

  const refreshModel = useCallback(async () => {
    try {
      const m = await apiJson<ModelCard>('/v1/model')
      setModelName(m.id)
    } catch {
      setModelName(null)
    }
  }, [])

  const refresh = useCallback(async () => {
    try {
      const p = await apiJson<AuthPermissionResponse>('/v1/auth/permission')
      setPermission(p.permission)
      setConnError(null)
    } catch (e) {
      setPermission(null)
      setConnError(isUnauthorized(e) ? 'Invalid/missing API key — open Connection settings' : describeError(e))
    }
    try {
      setHealth(await apiJson<HealthCheckResponse>('/health'))
    } catch {
      setHealth(null)
    }
    void refreshModel()
  }, [refreshModel])

  useEffect(() => {
    applyTheme()
    void refresh()
    const unsub = subscribeSettings(() => void refresh())
    const onModel = () => void refreshModel()
    window.addEventListener(MODEL_CHANGED_EVENT, onModel)
    return () => { unsub(); window.removeEventListener(MODEL_CHANGED_EVENT, onModel) }
  }, [refresh, refreshModel])

  useEffect(() => { void refreshModel() }, [location.pathname, refreshModel])

  const saveConn = () => {
    updateSettings({ baseUrl: draftBase.trim().replace(/\/+$/, '') || 'http://127.0.0.1:5000', apiKey: draftKey.trim() })
    setShowConn(false)
  }

  return (
    <AppCtx.Provider value={{ permission, isAdmin: permission === 'admin', modelName, health, connError, refresh, refreshModel }}>
      <header className="topbar">
        <nav>
          <NavLink to="/" end>Chat</NavLink>
          <NavLink to="/notebook">Notebook</NavLink>
          <NavLink to="/status">Status</NavLink>
          <NavLink to="/admin">Admin</NavLink>
        </nav>
        <span className="model-name">{modelName ?? 'no model loaded'}</span>
        <span className="badge" title="Permission for the configured key">{permission ?? '…'}</span>
        <button onClick={() => { setDraftBase(settings.baseUrl); setDraftKey(settings.apiKey); setShowConn(true) }}>Connection</button>
        <button onClick={() => updateSettings({ theme: settings.theme === 'dark' ? 'light' : 'dark' })}>{settings.theme === 'dark' ? '☀' : '☾'}</button>
      </header>
      {connError && <div className="banner error" role="alert">{connError}</div>}
      {health && health.status !== 'healthy' && (
        <div className="banner warn">Backend unhealthy: {health.issues.map((i) => JSON.stringify(i)).join('; ')}</div>
      )}
      {permission === 'api' && <div className="banner info">API key: lists show only the loaded object; admin actions are disabled (Admin key required).</div>}
      <main className="page"><Outlet /></main>
      {showConn && (
        <div className="dialog-backdrop" onClick={() => setShowConn(false)}>
          <div className="dialog" onClick={(e) => e.stopPropagation()}>
            <h2>Connection</h2>
            <label>Base URL <input value={draftBase} onChange={(e) => setDraftBase(e.target.value)} placeholder="http://127.0.0.1:5000" /></label>
            <label>API key <input type="password" value={draftKey} onChange={(e) => setDraftKey(e.target.value)} placeholder="admin or api key" /></label>
            <div className="row"><button onClick={saveConn}>Save</button><button onClick={() => setShowConn(false)}>Cancel</button></div>
          </div>
        </div>
      )}
    </AppCtx.Provider>
  )
}
