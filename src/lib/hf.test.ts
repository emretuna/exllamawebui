import { afterEach, describe, expect, it, vi } from 'vitest'
import { filterCollectionModels, formatBytes, formatCount, hfCollectionModels, hfHeaders, hfModelConfig, hfRefs, hfSearch, hfSearchUrl, hfTree, isInstalled, modelPrecisions, paginate, repoSize, sortQuantBranches, withoutExl3 } from './hf'
import type { HfModel } from './hf'

describe('hfHeaders', () => {
  it('returns no headers for an empty token', () => {
    expect(hfHeaders('')).toEqual({})
  })
  it('returns a bearer header for a token', () => {
    expect(hfHeaders('hf_x')).toEqual({ Authorization: 'Bearer hf_x' })
  })
})

describe('hfSearchUrl', () => {
  it('lists all text-generation models by default and carries search/sort without other=', () => {
    const url = hfSearchUrl({ q: 'qwen', sort: 'likes' })
    expect(url).toContain('filter=text-generation&filter=safetensors')
    expect(url).not.toContain('filter=exllamav3')
    expect(url).toContain('search=qwen')
    expect(url).toContain('sort=likes')
    expect(url).not.toContain('other=')
  })
  it('maps recommended sort to HF downloads (client re-ranks)', () => {
    const url = hfSearchUrl({ q: '', sort: 'recommended' })
    expect(url).toContain('sort=downloads')
    expect(url).not.toContain('sort=recommended')
  })
  it('expands popularity fields so counts/likes/tags are returned', () => {
    const url = hfSearchUrl({ q: '', sort: 'downloads' })
    expect(url).toContain('expand[]=downloads')
    expect(url).toContain('expand[]=downloadsAllTime')
    expect(url).toContain('expand[]=likes')
    expect(url).toContain('expand[]=lastModified')
    expect(url).toContain('expand[]=createdAt')
  })
  it('switches tag filters per precision: exl3, then unquantized fp16/bf16 text-generation safetensors', () => {
    expect(hfSearchUrl({ q: '', sort: 'downloads', precision: 'exl3' })).toContain('filter=exl3&')
    const fp16 = hfSearchUrl({ q: '', sort: 'downloads', precision: 'fp16' })
    expect(fp16).toContain('filter=fp16&filter=text-generation&filter=safetensors')
    expect(fp16).not.toContain('filter=exllamav3')
    expect(hfSearchUrl({ q: '', sort: 'downloads', precision: 'bf16' })).toContain('filter=bf16&filter=text-generation&filter=safetensors')
  })
})

describe('hfSearch parsing', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })
  it('keeps missing counts null (unknown) instead of 0 and falls back to cardData', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => [
          { id: 'a/b', downloads: 52083, cardData: { pipeline_tag: 'text-generation', tags: ['exl3'] } },
          { id: 'c/d', downloads: 0, downloadsAllTime: 644317, likes: 52 },
        ],
      })),
    )
    const [first, second] = await hfSearch({ q: '', sort: 'downloads' }, '')
    expect(first.downloads).toBe(52083)
    expect(first.downloadsAllTime).toBeNull()
    expect(first.likes).toBeNull()
    expect(first.pipeline_tag).toBe('text-generation')
    expect(first.tags).toEqual(['exl3'])
    expect(second.downloads).toBe(0)
    expect(second.downloadsAllTime).toBe(644317)
    expect(second.likes).toBe(52)
  })
  it('hfCollectionModels fetches collection members by author and preserves collection order', async () => {
    const fetchMock = vi.fn(async (url: unknown, _init?: unknown) => {
      const href = String(url)
      if (href.includes('/collections/test-owner/test-col')) {
        return {
          ok: true,
          json: async () => ({
            items: [
              { type: 'model', id: 'owner-a/M2', author: 'owner-a' },
              { type: 'dataset', id: 'owner-a/ds', author: 'owner-a' },
              { type: 'model', id: 'owner-a/M1', author: 'owner-a' },
            ],
          }),
        }
      }
      return {
        ok: true,
        json: async () => [
          { id: 'owner-a/M1', downloads: 9, createdAt: '2026-01-01T00:00:00Z', cardData: { license: 'mit', tags: ['qwen'] } },
          { id: 'owner-a/Extra', downloads: 99 },
          { id: 'owner-a/M2', downloads: 5, likes: 3 },
        ],
      }
    })
    vi.stubGlobal('fetch', fetchMock)
    const models = await hfCollectionModels('test-owner/test-col')
    expect(models.map((m) => m.id)).toEqual(['owner-a/M2', 'owner-a/M1'])
    expect(models[1]).toMatchObject({ downloads: 9, license: 'mit', createdAt: '2026-01-01T00:00:00Z', tags: ['qwen'] })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect(fetchMock.mock.calls[0][1]).toBeUndefined()
    expect(fetchMock.mock.calls[1][1]).toBeUndefined()
    const authorUrl = String(fetchMock.mock.calls[1][0])
    expect(authorUrl).toContain('/models?author=owner-a&limit=1000')
    expect(authorUrl).toContain('expand[]=createdAt')
    await hfCollectionModels('test-owner/test-col')
    expect(fetchMock).toHaveBeenCalledTimes(2)
  })
  it('hfTree is recursive and prefers lfs.size', async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => ({
      ok: true,
      json: async () => [
        { type: 'file', path: 'm.safetensors', size: 120, lfs: { size: 999 } },
        { type: 'file', path: 'sub/n.safetensors', size: 1 },
      ],
    }))
    vi.stubGlobal('fetch', fetchMock)
    const tree = await hfTree('a/b', '')
    expect(String(fetchMock.mock.calls[0][0])).toContain('/models/a/b/tree/main?recursive=true')
    expect(String(fetchMock.mock.calls[0][0])).not.toContain('%2F')
    expect(repoSize(tree)).toBe(1000)
  })
  it('fetches a named branch tree without attaching a token', async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => ({
      ok: true,
      json: async () => [{ type: 'file', path: 'model.safetensors', lfs: { size: 41099223994 } }],
    }))
    vi.stubGlobal('fetch', fetchMock)
    const tree = await hfTree('turboderp/Qwen4-35B-A3B-exl3', '', '4.17bpw_h5_ng8')
    const url = String(fetchMock.mock.calls[0][0])
    expect(url).toContain('/models/turboderp/Qwen4-35B-A3B-exl3/tree/4.17bpw_h5_ng8?recursive=true')
    expect(fetchMock.mock.calls[0][1]).toEqual({ headers: {} })
    expect(repoSize(tree)).toBe(41099223994)
  })
})

describe('hfRefs and sortQuantBranches', () => {
  it('lists non-main branches without auth and caches the request', async () => {
    const fetchMock = vi.fn(async (..._args: unknown[]) => ({
      ok: true,
      json: async () => ({
        branches: [
          { name: 'main', targetCommit: 'a' },
          { name: '4.17bpw_h5_ng8', targetCommit: 'b' },
          { name: '2.17bpw_h3_ng8', targetCommit: 'c' },
          { bad: true },
        ],
      }),
    }))
    vi.stubGlobal('fetch', fetchMock)
    const branches = await hfRefs('test-owner/test-branches')
    expect(branches).toEqual(['4.17bpw_h5_ng8', '2.17bpw_h3_ng8'])
    expect(String(fetchMock.mock.calls[0][0])).toContain('/models/test-owner/test-branches/refs')
    expect(fetchMock.mock.calls[0][1]).toBeUndefined()
    await hfRefs('test-owner/test-branches')
    expect(fetchMock).toHaveBeenCalledTimes(1)
  })
  it('sorts branches by numeric bpw ascending with non-bpw names last', () => {
    expect(sortQuantBranches(['SCP_6.00bpw', 'mainless', '2.20bpw', '10.0bpw', '2.20bpw', 'abc'])).toEqual([
      '2.20bpw',
      'SCP_6.00bpw',
      '10.0bpw',
      'abc',
      'mainless',
    ])
  })
})

describe('filterCollectionModels', () => {
  const make = (id: string, extra: Partial<HfModel> = {}): HfModel => ({
    id,
    likes: null,
    downloads: null,
    downloadsAllTime: null,
    createdAt: null,
    pipeline_tag: null,
    lastModified: null,
    license: null,
    base_model: null,
    tags: [],
    ...extra,
  })
  it('filters by query across id/tags/base model and sorts selected fields', () => {
    const models = [
      make('turboderp/Qwen4-35B-exl3', { downloads: 10, likes: 2, createdAt: '2026-01-02T00:00:00Z', tags: ['qwen'] }),
      make('turboderp/Llama3-8B-exl3', { downloads: 30, likes: 1, createdAt: '2026-03-01T00:00:00Z', base_model: 'meta-llama/Llama-3' }),
      make('turboderp/Gemma-9B-exl3', { downloads: 20, likes: 9, createdAt: '2026-02-01T00:00:00Z' }),
    ]
    expect(filterCollectionModels(models, 'qwen', 'downloads').map((m) => m.id)).toEqual(['turboderp/Qwen4-35B-exl3'])
    expect(filterCollectionModels(models, 'llama-3', 'downloads').map((m) => m.id)).toEqual(['turboderp/Llama3-8B-exl3'])
    expect(filterCollectionModels(models, '', 'downloads').map((m) => m.id)).toEqual([
      'turboderp/Llama3-8B-exl3',
      'turboderp/Gemma-9B-exl3',
      'turboderp/Qwen4-35B-exl3',
    ])
    expect(filterCollectionModels(models, '', 'likes').map((m) => m.id)).toEqual([
      'turboderp/Gemma-9B-exl3',
      'turboderp/Qwen4-35B-exl3',
      'turboderp/Llama3-8B-exl3',
    ])
    expect(filterCollectionModels(models, '', 'createdAt').map((m) => m.id)).toEqual([
      'turboderp/Llama3-8B-exl3',
      'turboderp/Gemma-9B-exl3',
      'turboderp/Qwen4-35B-exl3',
    ])
    expect(filterCollectionModels(models, '', 'recommended').map((m) => m.id)).toEqual([
      'turboderp/Llama3-8B-exl3',
      'turboderp/Gemma-9B-exl3',
      'turboderp/Qwen4-35B-exl3',
    ])
  })
  it('narrows the collection by weight format before searching', () => {
    const mixed = [
      make('turboderp/Qwen4-35B-exl3', { downloads: 10, tags: ['qwen'] }),
      make('turboderp/Mistral-7B-fp16', { downloads: 5, tags: ['fp16'] }),
    ]
    expect(filterCollectionModels(mixed, '', 'downloads', 'fp16').map((m) => m.id)).toEqual(['turboderp/Mistral-7B-fp16'])
    expect(filterCollectionModels(mixed, 'qwen', 'downloads', 'fp16')).toEqual([])
    expect(filterCollectionModels(mixed, '', 'downloads', 'exl3').map((m) => m.id)).toEqual(['turboderp/Qwen4-35B-exl3'])
  })
})

describe('modelPrecisions', () => {
  it('reads weight formats from the id and tags, bpw counting as EXL3', () => {
    expect(modelPrecisions({ id: 'a/b', tags: ['exl3', 'exllamav3', 'safetensors'] })).toEqual(['exl3'])
    expect(modelPrecisions({ id: 'a/b', tags: ['4.17bpw', 'text-generation'] })).toEqual(['exl3'])
    expect(modelPrecisions({ id: 'turboderp/Qwen4-35B-exl3', tags: [] })).toEqual(['exl3'])
    expect(modelPrecisions({ id: 'a/b', tags: ['FP16'] })).toEqual(['fp16'])
    expect(modelPrecisions({ id: 'a/b', tags: ['bfloat16'] })).toEqual(['bf16'])
    expect(modelPrecisions({ id: 'a/b', tags: ['safetensors'] })).toEqual([])
  })
})

describe('withoutExl3', () => {
  it('drops EXL3 rows so All does not repeat the EXL3 chip', () => {
    const rows = [
      { id: 'a/Qwen-exl3', tags: [] },
      { id: 'a/Llama-fp16', tags: ['fp16'] },
      { id: 'a/Thing', tags: ['4.5bpw'] },
    ]
    expect(withoutExl3(rows)).toEqual([{ id: 'a/Llama-fp16', tags: ['fp16'] }])
  })
})

describe('hfModelConfig', () => {
  it('fetches config.json from the repo and tolerates failures', async () => {
    const calls: string[] = []
    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(url)
      return new Response(JSON.stringify({ num_hidden_layers: 32 }), { status: 200 })
    })
    expect(await hfModelConfig('org/model')).toEqual({ num_hidden_layers: 32 })
    expect(calls[0]).toBe('https://huggingface.co/org/model/resolve/main/config.json')
    vi.stubGlobal('fetch', async () => new Response('nope', { status: 404 }))
    expect(await hfModelConfig('org/missing')).toBeNull()
    vi.unstubAllGlobals()
  })
})

describe('formatCount', () => {
  it('compacts counts', () => {
    expect(formatCount(0)).toBe('0')
    expect(formatCount(950)).toBe('950')
    expect(formatCount(52083)).toBe('52.1K')
    expect(formatCount(1500)).toBe('1.5K')
    expect(formatCount(644317)).toBe('644.3K')
    expect(formatCount(2.5e6)).toBe('2.5M')
  })
})
describe('paginate', () => {
  const items = Array.from({ length: 25 }, (_, i) => i + 1)
  it('slices pages of 10 and reports total pages', () => {
    expect(paginate(items, 1, 10)).toEqual({ rows: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], page: 1, totalPages: 3 })
    expect(paginate(items, 3, 10).rows).toEqual([21, 22, 23, 24, 25])
  })
  it('clamps out-of-range pages', () => {
    expect(paginate(items, 99, 10).page).toBe(3)
    expect(paginate(items, 0, 10).page).toBe(1)
    expect(paginate([], 5, 10)).toEqual({ rows: [], page: 1, totalPages: 1 })
  })
})

describe('repoSize', () => {
  it('sums file sizes only', () => {
    expect(
      repoSize([
        { type: 'file', path: 'a.safetensors', size: 100 },
        { type: 'directory', path: 'subdir', size: 999 },
        { type: 'file', path: 'b.json', size: 23 },
        { type: 'file', path: 'no-size.txt' },
      ]),
    ).toBe(123)
  })
})

describe('formatBytes', () => {
  it('formats zero and gigabytes', () => {
    expect(formatBytes(0)).toBe('0 B')
    expect(formatBytes(55.98e9)).toBe('56.0 GB')
  })
})

describe('isInstalled', () => {
  it('matches by folder name or suffix', () => {
    expect(isInstalled('a/b/Qwen-EXL3', ['Qwen-EXL3'])).toBe(true)
    expect(isInstalled('a/b/Qwen-EXL3', ['x/Qwen-EXL3/'])).toBe(true)
    expect(isInstalled('a/b/Qwen-EXL3', ['Other'])).toBe(false)
  })
})
