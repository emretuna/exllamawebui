import { afterEach, describe, expect, it, vi } from 'vitest'
import { api, apiUrl, sseData } from './client'
import { settings } from '../settings'

function sseResponse(text: string): Response {
  const bytes = new TextEncoder().encode(text)
  return new Response(new ReadableStream({ start(c) { c.enqueue(bytes); c.close() } }))
}

async function collect(res: Response): Promise<string[]> {
  const out: string[] = []
  for await (const d of sseData(res)) out.push(d)
  return out
}

afterEach(() => vi.restoreAllMocks())

describe('apiUrl', () => {
  it('strips trailing slashes', () => {
    expect(apiUrl('/v1/model', 'http://127.0.0.1:5000///')).toBe('http://127.0.0.1:5000/v1/model')
    expect(apiUrl('/v1/model', 'http://127.0.0.1:5000')).toBe('http://127.0.0.1:5000/v1/model')
  })
})

describe('sseData', () => {
  it('splits \\n\\n blocks and passes [DONE] through', async () => {
    expect(await collect(sseResponse('data: {"a":1}\n\ndata: [DONE]\n\n'))).toEqual(['{"a":1}', '[DONE]'])
  })
  it('splits \\r\\n\\r\\n blocks', async () => {
    expect(await collect(sseResponse('data: x\r\n\r\ndata: y\r\n\r\n'))).toEqual(['x', 'y'])
  })
  it('joins multi-line data fields', async () => {
    expect(await collect(sseResponse('data: line1\ndata: line2\n\n'))).toEqual(['line1\nline2'])
  })
  it('yields nothing for an empty body', async () => {
    expect(await collect(sseResponse(''))).toEqual([])
  })
  it('keeps the final event when the stream ends without a blank line', async () => {
    expect(await collect(sseResponse('data: {"a":1}\n\ndata: [DONE]'))).toEqual(['{"a":1}', '[DONE]'])
  })
  it('flushes the decoder at EOF so a multi-byte character split across chunks survives', async () => {
    const text = 'data: {"t":"héllo"}\n\n'
    const bytes = new TextEncoder().encode(text)
    const cut = new TextEncoder().encode(text.slice(0, text.indexOf('é'))).length + 1 // mid-é
    const res = new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(bytes.slice(0, cut))
          c.enqueue(bytes.slice(cut))
          c.close()
        },
      }),
    )
    expect(await collect(res)).toEqual(['{"t":"héllo"}'])
  })
  it('keeps streaming past malformed or data-less events', async () => {
    expect(await collect(sseResponse('data: not json\n\nevent: ping\n\ndata: {"ok":1}\n\n'))).toEqual(['not json', '{"ok":1}'])
  })
  it('cancels the reader on early exit ([DONE]) and releases the lock', async () => {
    let cancelled = false
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode('data: [DONE]\n\n'))
      },
      cancel() {
        cancelled = true
      },
    })
    const out: string[] = []
    for await (const d of sseData(new Response(stream))) {
      out.push(d)
      break
    }
    expect(out).toEqual(['[DONE]'])
    expect(cancelled).toBe(true)
    expect(stream.locked).toBe(false)
  })
  it('propagates a user cancellation (AbortError) and still releases the lock', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode('data: x\n\n'))
      },
      pull(c) {
        c.error(new DOMException('The operation was aborted.', 'AbortError'))
      },
    })
    await expect(collect(new Response(stream))).rejects.toMatchObject({ name: 'AbortError' })
    expect(stream.locked).toBe(false)
  })
  it('surfaces a network interruption', async () => {
    const stream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(new TextEncoder().encode('data: x\n\n'))
      },
      pull(c) {
        c.error(new TypeError('fetch failed'))
      },
    })
    await expect(collect(new Response(stream))).rejects.toThrow('fetch failed')
    expect(stream.locked).toBe(false)
  })
})

describe('api error mapping', () => {
  it('maps {detail:[{loc,msg}]}', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ detail: [{ loc: ['body', 'x'], msg: 'bad' }] }), { status: 422, headers: { 'content-type': 'application/json' } })))
    await expect(api('/v1/x')).rejects.toMatchObject({ status: 422, message: 'body.x: bad' })
  })
  it('maps {error:{message}}', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ error: { message: 'boom' } }), { status: 400 })))
    await expect(api('/v1/x')).rejects.toMatchObject({ status: 400, message: 'boom' })
  })
  it('falls back to status text for non-JSON bodies', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => new Response('nope', { status: 500, statusText: 'Server Error' })))
    await expect(api('/v1/x')).rejects.toMatchObject({ status: 500 })
  })
  it('falls back to the session key when the settings key is blank', async () => {
    const prev = settings.apiKey
    settings.apiKey = ''
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) =>
        k === 'exllamawebui.session' ? JSON.stringify({ apiKey: 'sesskey', permission: 'api', expiresAt: null }) : null,
      setItem: () => {},
      removeItem: () => {},
    })
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await api('/v1/model')
    const init = (fetchMock.mock.calls[0] as unknown[])[1] as { headers: Record<string, string> }
    expect(init.headers.Authorization).toBe('Bearer sesskey')
    settings.apiKey = prev
    vi.unstubAllGlobals()
  })
  it('sends bearer key when set', async () => {
    const prev = settings.apiKey
    settings.apiKey = 'sekrit'
    const fetchMock = vi.fn(async () => new Response('{}', { status: 200 }))
    vi.stubGlobal('fetch', fetchMock)
    await api('/v1/model')
    const init = (fetchMock.mock.calls[0] as unknown[])[1] as { headers: Record<string, string> }
    expect(init.headers.Authorization).toBe('Bearer sekrit')
    settings.apiKey = prev
  })
})
