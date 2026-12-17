// Ported from tabbyAPI/endpoints/ui/static/shared.js (api/apiUrl/sseData).
import { resolveLogin, settings } from '../settings'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export function apiUrl(path: string, baseUrl: string = settings.baseUrl): string {
  return baseUrl.replace(/\/+$/, '') + path
}

export async function errorMessage(res: Response): Promise<string> {
  try {
    const body = await res.json()
    const detail = body?.detail ?? body?.error?.message ?? body?.error ?? body
    if (Array.isArray(detail)) {
      return detail.map((d: { loc?: unknown[]; msg?: string }) => `${(d.loc || []).join('.')}: ${d.msg}`).join('\n')
    }
    return typeof detail === 'string' ? detail : JSON.stringify(detail)
  } catch {
    return `${res.status} ${res.statusText}`
  }
}

export interface ApiOpts {
  method?: string
  body?: unknown
  signal?: AbortSignal
}

export async function api(path: string, { method = 'GET', body, signal }: ApiOpts = {}): Promise<Response> {
  const headers: Record<string, string> = {}
  // Fall back to the session key: a sign-out in another tab can blank the shared
  // settings key while this tab's session record remains (requests would go out
  // unauthenticated and 401 with "Please provide an API key").
  const key = settings.apiKey || resolveLogin()?.apiKey
  if (key) headers.Authorization = `Bearer ${key}`
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(apiUrl(path), {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  })
  if (!res.ok) throw new ApiError(res.status, await errorMessage(res))
  return res
}

export async function apiJson<T>(path: string, opts: ApiOpts = {}): Promise<T> {
  const res = await api(path, opts)
  return (await res.json()) as T
}

export async function apiText(path: string, opts: ApiOpts = {}): Promise<string> {
  const res = await api(path, opts)
  return res.text()
}

const SSE_BLOCK_SEP = /\r\n\r\n|\n\n|\r\r/

/** Data field of one SSE block: data: lines joined with \n per spec; null when the block has none. */
function sseBlockData(block: string): string | null {
  const data: string[] = []
  for (const line of block.split(/\r\n|\r|\n/)) {
    if (!line.startsWith('data:')) continue
    data.push(line.slice(5).replace(/^ /, ''))
  }
  return data.length ? data.join('\n') : null
}

// Yields the data field of each SSE block split on blank lines; multi-line
// data: fields join with \n per SSE spec. [DONE] passes through untouched.
export async function* sseData(res: Response): AsyncGenerator<string> {
  if (!res.body) return
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  try {
    for (;;) {
      const { value, done } = await reader.read()
      if (done) {
        // Flush: a multi-byte character may straddle the last chunk.
        buffer += decoder.decode()
        break
      }
      buffer += decoder.decode(value, { stream: true })
      let match: RegExpExecArray | null
      while ((match = SSE_BLOCK_SEP.exec(buffer))) {
        const block = buffer.slice(0, match.index)
        buffer = buffer.slice(match.index + match[0].length)
        const data = sseBlockData(block)
        if (data !== null) yield data
      }
    }
    // EOF without a trailing blank line: keep the last event instead of dropping tokens.
    const tail = sseBlockData(buffer)
    if (tail !== null) yield tail
  } finally {
    // Early exit ([DONE], consumer break) or failure: close the connection and
    // always release the lock.
    try {
      await reader.cancel()
    } catch {
      // already errored or closed
    }
    reader.releaseLock()
  }
}

export function describeError(e: unknown): string {
  if (e instanceof ApiError) return e.message
  if (e instanceof TypeError) return `Network error reaching ${settings.baseUrl} (${e.message}). Check the server is running and network.allowed_origins permits this origin.`
  if (e instanceof Error) return e.message
  return String(e)
}

export function isUnauthorized(e: unknown): boolean {
  return e instanceof ApiError && e.status === 401
}
