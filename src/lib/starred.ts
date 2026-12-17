export const STAR_KEY = 'exllamawebui.status.starred.v1'
export const LEGACY_STAR_KEY = 'exllamawebui.status.starred'

export function loadStarred(): string[] {
  try {
    const p: unknown = JSON.parse(localStorage.getItem(STAR_KEY) ?? localStorage.getItem(LEGACY_STAR_KEY) ?? '[]')
    return Array.isArray(p) ? p.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

export function saveStarred(names: string[]): void {
  try {
    localStorage.setItem(STAR_KEY, JSON.stringify(names))
  } catch {
    // storage unavailable
  }
}

/** The model the dashboard asks TabbyAPI to load on startup: the most recent star. */
export function startupStarred(names: string[]): string | null {
  return names.length > 0 ? names[names.length - 1] : null
}
