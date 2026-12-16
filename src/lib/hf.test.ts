import { afterEach, describe, expect, it, vi } from 'vitest'
import { formatBytes, formatCount, hfHeaders, hfSearch, hfSearchUrl, hfTree, isInstalled, paginate, repoSize } from './hf'

describe('hfHeaders', () => {
  it('returns no headers for an empty token', () => {
    expect(hfHeaders('')).toEqual({})
  })
  it('returns a bearer header for a token', () => {
    expect(hfHeaders('hf_x')).toEqual({ Authorization: 'Bearer hf_x' })
  })
})

describe('hfSearchUrl', () => {
  it('filters by exllamav3 tag and carries search/sort without other=', () => {
    const url = hfSearchUrl({ q: 'qwen', sort: 'likes' })
    expect(url).toContain('filter=exllamav3')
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
