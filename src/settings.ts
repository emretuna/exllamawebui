// Connection settings shared with the builtin UI: same localStorage key and
// shape ({baseUrl, apiKey, theme, markdown}) under `tabby-ui.settings`.
export interface Settings {
  baseUrl: string
  apiKey: string
  theme: 'dark' | 'light'
  markdown: boolean
}

export const SETTINGS_KEY = 'tabby-ui.settings'
export const DEFAULT_BASE_URL = 'http://127.0.0.1:5000'
export const MODEL_CHANGED_EVENT = 'tabby-model-changed'

const listeners = new Set<() => void>()

function loadStored(): Settings {
  let parsed: Partial<Settings> = {}
  try {
    const raw = localStorage.getItem(SETTINGS_KEY)
    if (raw) parsed = JSON.parse(raw) as Partial<Settings>
  } catch {
    parsed = {}
  }
  return {
    baseUrl: typeof parsed.baseUrl === 'string' && parsed.baseUrl ? parsed.baseUrl : DEFAULT_BASE_URL,
    apiKey: typeof parsed.apiKey === 'string' ? parsed.apiKey : '',
    theme: parsed.theme === 'light' ? 'light' : 'dark',
    markdown: parsed.markdown !== false,
  }
}

export const settings: Settings = loadStored()

export function persistSettings(): void {
  try {
    localStorage.setItem(
      SETTINGS_KEY,
      JSON.stringify({
        baseUrl: settings.baseUrl,
        apiKey: settings.apiKey,
        theme: settings.theme,
        markdown: settings.markdown,
      }),
    )
  } catch {
    // Storage unavailable/full: settings live for this tab only.
  }
  for (const fn of listeners) fn()
}

export function subscribeSettings(fn: () => void): () => void {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function updateSettings(patch: Partial<Settings>): void {
  Object.assign(settings, patch)
  persistSettings()
  applyTheme()
}

export function applyTheme(): void {
  document.documentElement.dataset.theme = settings.theme
}

// The server prints `http://host:port/ui/#key=<admin key>` at startup and the
// installer passes `#key=...&baseUrl=...`. Adopt fragment params, persist,
// then strip the fragment (port/extension of builtin takeKeyFromLink()).
export function takeKeyFromLink(loc: Location = window.location): boolean {
  const params = new URLSearchParams(loc.hash.slice(1))
  const key = params.get('key')
  const baseUrl = params.get('baseUrl')
  if (!key && !baseUrl) return false
  if (key) settings.apiKey = key
  settings.baseUrl = baseUrl ?? DEFAULT_BASE_URL
  persistSettings()
  history.replaceState(null, '', loc.pathname + loc.search)
  return true
}

export function announceModelChange(): void {
  window.dispatchEvent(new CustomEvent(MODEL_CHANGED_EVENT))
}
