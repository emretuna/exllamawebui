import { afterEach, describe, expect, it, vi } from 'vitest'

describe('persistSettings theme preservation', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
    vi.resetModules()
  })

  it('keeps the builtin theme value when writing settings', async () => {
    const store = new Map<string, string>([
      ['tabby-ui.settings', JSON.stringify({ baseUrl: 'http://127.0.0.1:5000', apiKey: 'k', theme: 'matrix', markdown: true })],
    ])
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
    vi.resetModules()
    // Dynamic import is required here: settings captures localStorage at load,
    // so the stub must be installed before a fresh module evaluation.
    const mod = await import('@/settings')
    mod.updateSettings({ markdown: false })
    const written = JSON.parse(store.get('tabby-ui.settings') ?? '{}') as { theme?: string; markdown?: boolean }
    expect(written.theme).toBe('matrix')
    expect(written.markdown).toBe(false)
  })

  it('keeps a non-remembered sign-in key out of localStorage, even on later settings writes', async () => {
    const store = new Map<string, string>([
      ['tabby-ui.settings', JSON.stringify({ baseUrl: 'http://127.0.0.1:5000', apiKey: 'old', theme: 'matrix', markdown: true })],
    ])
    const session = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => session.get(k) ?? null,
      setItem: (k: string, v: string) => void session.set(k, v),
      removeItem: (k: string) => void session.delete(k),
    })
    vi.resetModules()
    const mod = await import('@/settings')
    mod.saveSession('fresh', 'admin', false)
    expect(mod.settings.apiKey).toBe('fresh')
    expect(JSON.parse(session.get('exllamawebui.session') ?? '{}')).toMatchObject({ apiKey: 'fresh', expiresAt: null })
    expect(store.has('exllamawebui.session')).toBe(false)
    mod.updateSettings({ markdown: false })
    expect((JSON.parse(store.get('tabby-ui.settings') ?? '{}') as { apiKey?: string }).apiKey).toBe('old')
  })

  it('persists the key for a remembered sign-in', async () => {
    const store = new Map<string, string>()
    const session = new Map<string, string>()
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
    vi.stubGlobal('sessionStorage', {
      getItem: (k: string) => session.get(k) ?? null,
      setItem: (k: string, v: string) => void session.set(k, v),
      removeItem: (k: string) => void session.delete(k),
    })
    vi.resetModules()
    const mod = await import('@/settings')
    mod.saveSession('fresh', 'admin', true)
    expect((JSON.parse(store.get('tabby-ui.settings') ?? '{}') as { apiKey?: string }).apiKey).toBe('fresh')
    expect(JSON.parse(store.get('exllamawebui.session') ?? '{}')).toMatchObject({ apiKey: 'fresh', permission: 'admin' })
  })

  it('derives the dark choice from a builtin dark theme', async () => {
    const store = new Map<string, string>([
      ['tabby-ui.settings', JSON.stringify({ baseUrl: 'http://127.0.0.1:5000', apiKey: '', theme: 'matrix', markdown: true })],
    ])
    vi.stubGlobal('localStorage', {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    })
    vi.resetModules()
    const mod = await import('@/settings')
    expect(mod.loadThemeChoice()).toBe('dark')
    expect(store.get('exllamawebui.theme')).toBe('dark')
  })
})
