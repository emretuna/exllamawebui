// Display helpers: render a schema/backend default inside an input when the
// value itself is unset. Display only — callers keep the value unset, so the
// payload still omits it and the server default applies.

export function scalarText(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean' ? String(value) : ''
}

/** Boolean default as sent by a schema: real booleans, or "true"/"false" strings. */
export function boolDefaultValue(value: unknown): boolean | null {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') {
    const lower = value.trim().toLowerCase()
    if (lower === 'true') return true
    if (lower === 'false') return false
  }
  return null
}

export function numericText(value: unknown): string {
  if (typeof value === 'number') return String(value)
  if (typeof value === 'string' && value.trim() !== '' && !Number.isNaN(Number(value))) return value
  return ''
}
