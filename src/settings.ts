import type { RuntimeSpecs } from '@/lib/specs'

// Connection settings shared with the builtin UI: same localStorage key
// `tabby-ui.settings`. This app's theme choice lives separately under
// `exllamawebui.theme`; the builtin's raw `theme` string is preserved
// verbatim on every write (never rewritten).
export interface Settings {
  baseUrl: string
  apiKey: string
  markdown: boolean
}

export const SETTINGS_KEY = 'tabby-ui.settings'

declare global { interface Window { __EXLLAMA_RUNTIME__?: { apiBaseUrl?: string; specs?: RuntimeSpecs } } }
// Served by /runtime-config.js (installer-written); absent in dev/tests. Well-known global, no schema.
const runtimeConfig: { apiBaseUrl?: string; specs?: RuntimeSpecs } | undefined =
  (globalThis as typeof globalThis & { __EXLLAMA_RUNTIME__?: { apiBaseUrl?: string; specs?: RuntimeSpecs } }).__EXLLAMA_RUNTIME__
/** PC specs detected by install.sh on the serving machine; undefined when not served by the installer. */
export const RUNTIME_SPECS: RuntimeSpecs | undefined = runtimeConfig?.specs
export const DEFAULT_BASE_URL =
  typeof runtimeConfig?.apiBaseUrl === 'string' && runtimeConfig.apiBaseUrl ? runtimeConfig.apiBaseUrl : 'http://127.0.0.1:5000'
export const MODEL_CHANGED_EVENT = 'tabby-model-changed'

export type ThemeChoice = 'system' | 'light' | 'dark'
export const THEME_KEY = 'exllamawebui.theme'
export const DARK_THEMES = ['glass-dark', 'gippity-dark', 'unicorn-dark', 'ember', 'matrix', 'hot-dog-stand']

const listeners = new Set<() => void>()

interface StoredShape extends Partial<Settings> {
  theme?: unknown
}

function loadStored(): { settings: Settings; rawTheme: string | undefined } {
  let parsed: StoredShape = {}
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (raw) parsed = JSON.parse(raw) as StoredShape
  } catch {
    parsed = {}
  }
  return {
    settings: {
      baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl ? parsed.baseUrl : DEFAULT_BASE_URL,
      apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
      markdown: parsed.markdown !== false,
    },
    rawTheme: typeof parsed.theme === 'string' ? parsed.theme : undefined,
  }
}

const loaded = loadStored()
export const settings: Settings = loaded.settings
export const rawTheme: string | undefined = loaded.rawTheme

let themeChoiceValue: ThemeChoice | null = null

export function loadThemeChoice(): ThemeChoice {
  if (themeChoiceValue) return themeChoiceValue
  let stored: string | null = null
  try {
    stored = localStorage.getItem(THEME_KEY)
  } catch {
    stored = null
  }
  if (stored === 'system' || stored === 'light' || stored === 'dark') {
    themeChoiceValue = stored
    return themeChoiceValue
  }
  let derived: ThemeChoice = 'system'
  if (rawTheme === 'light' || rawTheme === 'gippity' || rawTheme === 'glass') derived = 'light'
  else if (rawTheme !== undefined && DARK_THEMES.includes(rawTheme)) derived = 'dark'
  themeChoiceValue = derived
  try {
    localStorage.setItem(THEME_KEY, derived)
  } catch {
    // storage unavailable
  }
  return themeChoiceValue
}

export function getThemeChoice(): ThemeChoice {
  return loadThemeChoice()
}

// A key from a non-remembered sign-in lives in memory + sessionStorage only; writes
// of other settings must not leak it into the shared localStorage settings.
let apiKeyEphemeral = false

function storedApiKey(): string {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    const parsed: unknown = raw ? JSON.parse(raw) : null
    if (!parsed || typeof parsed !== 'object' || !('apiKey' in parsed)) return ''
    return typeof parsed.apiKey === 'string' ? parsed.apiKey : ''
  } catch {
    return ''
  }
}

function notifySettings(): void {
  for (const fn of listeners) fn()
}

export function persistSettings(): void {
  try {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        baseUrl: settings.baseUrl,
        apiKey: apiKeyEphemeral ? storedApiKey() : settings.apiKey,
        markdown: settings.markdown,
        ...(rawTheme !== undefined ? { theme: rawTheme } : {}),
      }),
    )
  } catch {
    // Storage unavailable/full: settings live for this tab only.
  }
  notifySettings()
}

export function subscribeSettings(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function updateSettings(patch: Partial<Settings>): void {
  Object.assign(settings, patch)
  persistSettings()
}

export const SESSION_KEY = 'exllamawebui.session'
export const REMEMBER_DAYS = 30

export interface Session {
  apiKey: string
  permission: 'admin' | 'api' | null
  expiresAt: number | null
}

function parseSession(raw: string | null): Session | null {
  if (!raw) return null
  try {
    const p = JSON.parse(raw) as Partial<Session>
    if (!p || typeof p.apiKey !== 'string' || !p.apiKey) return null
    return {
      apiKey: p.apiKey,
      permission: p.permission === 'admin' || p.permission === 'api' ? p.permission : null,
      expiresAt: typeof p.expiresAt === 'number' ? p.expiresAt : null,
    }
  } catch {
    return null
  }
}

export function loadSession(): Session | null {
  const stores: { get: () => string | null; remove: () => void }[] = [
    {
      get: () => sessionStorage.getItem(SESSION_KEY),
      remove: () => sessionStorage.removeItem(SESSION_KEY),
    },
    {
      get: () => localStorage.getItem(SESSION_KEY),
      remove: () => localStorage.removeItem(SESSION_KEY),
    },
  ]
  for (const store of stores) {
    let raw: string | null = null
    try {
      raw = store.get()
    } catch {
      continue
    }
    if (!raw) continue
    const parsed = parseSession(raw)
    if (!parsed) continue
    if (parsed.expiresAt !== null && parsed.expiresAt < Date.now()) {
      try {
        store.remove()
      } catch {
        // storage unavailable
      }
      // saveSession also persisted this key in tabby-ui.settings (shared with
      // the builtin UI); without blanking a matching key, resolveLogin()'s
      // legacy fallback would resurrect the expired login forever.
      if (settings.apiKey && settings.apiKey === parsed.apiKey) {
        settings.apiKey = ''
        if (!apiKeyEphemeral) persistSettings()
      }
      return null
    }
    return parsed
  }
  return null
}

export function saveSession(apiKey: string, permission: Session['permission'], remember: boolean): void {
  const record: Session = {
    apiKey,
    permission,
    expiresAt: remember ? Date.now() + REMEMBER_DAYS * 86400000 : null,
  }
  try {
    if (remember) {
      localStorage.setItem(SESSION_KEY, JSON.stringify(record))
      sessionStorage.removeItem(SESSION_KEY)
    } else {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(record))
      localStorage.removeItem(SESSION_KEY)
    }
  } catch {
    // Blocked storage must not break login; settings.apiKey below still works for the tab.
  }
  if (remember) {
    apiKeyEphemeral = false
    updateSettings({ apiKey })
  } else {
    // Not remembered: this tab only, never the shared localStorage settings.
    apiKeyEphemeral = true
    settings.apiKey = apiKey
    notifySettings()
  }
}

export function clearSession(): void {
  try {
    sessionStorage.removeItem(SESSION_KEY)
  } catch {
    // storage unavailable
  }
  try {
    localStorage.removeItem(SESSION_KEY)
  } catch {
    // storage unavailable
  }
  apiKeyEphemeral = false
  updateSettings({ apiKey: '' })
}

export function resolveLogin(): Session | null {
  const session = loadSession()
  if (session) return session
  if (settings.apiKey) return { apiKey: settings.apiKey, permission: null, expiresAt: null }
  return null
}

export function isAuthenticated(): boolean {
  return resolveLogin() !== null
}

export function setTheme(t: ThemeChoice): void {
  themeChoiceValue = t
  try {
    localStorage.setItem(THEME_KEY, t)
  } catch {
    // storage unavailable
  }
  applyTheme()
  for (const fn of listeners) fn()
}

export function applyTheme(): void {
  const choice = loadThemeChoice()
  const dark =
    choice === 'dark' ||
    (choice === 'system' && typeof window !== 'undefined' && window.matchMedia('(prefers-color-scheme: dark)').matches)
  document.documentElement.classList.toggle('dark', dark)
}

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  const mq = window.matchMedia('(prefers-color-scheme: dark)')
  const onChange = () => {
    if (loadThemeChoice() === 'system') applyTheme()
  }
  if (typeof mq.addEventListener === 'function') mq.addEventListener('change', onChange)
}

// The server prints `http://host:port/ui/#key=<admin key>` at startup and the
// installer passes `#key=...&baseUrl=...`. Adopt fragment params, persist,
// then strip the fragment (port/extension of builtin takeKeyFromLink()).
export function takeKeyFromLink(loc: Location = window.location): boolean {
  const params = new URLSearchParams(loc.hash.slice(1))
  const key = params.get('key')
  const baseUrl = params.get('baseUrl')
  if (!key && !baseUrl) return false
  settings.baseUrl = baseUrl ?? DEFAULT_BASE_URL
  if (key) saveSession(key, 'admin', true)
  else persistSettings()
  history.replaceState(null, '', loc.pathname + loc.search)
  return true
}

export function announceModelChange(): void {
  window.dispatchEvent(new CustomEvent(MODEL_CHANGED_EVENT))
}
