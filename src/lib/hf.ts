export const HF_API = 'https://huggingface.co/api'
export const HF_FILTER_TAG = 'exllamav3'
export const HF_TOKEN_KEY = 'exllamawebui.hf.token'

/** 'recommended' maps to HF 'downloads' server-side; the client re-ranks by VRAM fit (see sortRecommended). */
export type HfSort = 'recommended' | 'downloads' | 'likes' | 'createdAt' | 'lastModified'

export interface HfModel {
  id: string
  /** null when HF didn't return the field (unknown, not zero). */
  likes: number | null
  /** Downloads in the last 30 days (HF's `downloads` field). */
  downloads: number | null
  downloadsAllTime: number | null
  pipeline_tag: string | null
  lastModified: string | null
  license: string | null
  base_model: string | null
  tags: string[]
}

export interface HfTreeEntry {
  type: 'file' | 'directory'
  path: string
  size?: number
}

export function hfHeaders(token: string): Record<string, string> {
  return token ? { Authorization: 'Bearer ' + token } : {}
}

export function hfSearchUrl(opts: { q: string; sort: HfSort; limit?: number; skip?: number }): string {
  return (
    HF_API +
    '/models?filter=' +
    HF_FILTER_TAG +
    '&limit=' +
    (opts.limit ?? 50) +
    (opts.skip ? '&skip=' + opts.skip : '') +
    '&sort=' +
    (opts.sort === 'recommended' ? 'downloads' : opts.sort) +
    '&direction=-1' +
    (opts.q ? '&search=' + encodeURIComponent(opts.q) : '') +
    '&expand[]=cardData&expand[]=downloads&expand[]=downloadsAllTime&expand[]=likes&expand[]=tags&expand[]=pipeline_tag&expand[]=lastModified'
  )
}

async function hfError(res: Response): Promise<string> {
  try {
    const body = (await res.json()) as { error?: unknown }
    if (typeof body?.error === 'string') return body.error
  } catch {
    // fall through to status line
  }
  return `${res.status} ${res.statusText}`
}

interface RawHfModel {
  id?: unknown
  likes?: unknown
  downloads?: unknown
  downloadsAllTime?: unknown
  pipeline_tag?: unknown
  lastModified?: unknown
  tags?: unknown
  cardData?: { license?: unknown; base_model?: unknown; pipeline_tag?: unknown; tags?: unknown } | null
}

function numOrNull(v: unknown): number | null {
  return typeof v === 'number' && Number.isFinite(v) ? v : null
}

function strList(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((t): t is string => typeof t === 'string') : []
}

function strOrNull(v: unknown): string | null {
  return typeof v === 'string' ? v : null
}

export async function hfSearch(opts: { q: string; sort: HfSort; limit?: number; skip?: number }, token: string): Promise<HfModel[]> {
  const res = await fetch(hfSearchUrl(opts), { headers: hfHeaders(token) })
  if (!res.ok) throw new Error(await hfError(res))
  const raw = (await res.json()) as RawHfModel[]
  return raw.map((item) => ({
    id: typeof item.id === 'string' ? item.id : '',
    likes: numOrNull(item.likes),
    downloads: numOrNull(item.downloads),
    downloadsAllTime: numOrNull(item.downloadsAllTime),
    pipeline_tag: strOrNull(item.pipeline_tag) ?? strOrNull(item.cardData?.pipeline_tag),
    lastModified: strOrNull(item.lastModified),
    license: strOrNull(item.cardData?.license),
    base_model: strOrNull(item.cardData?.base_model),
    tags: [...strList(item.tags), ...strList(item.cardData?.tags).filter((t) => !strList(item.tags).includes(t))],
  }))
}

export async function hfTree(repoId: string, token: string): Promise<HfTreeEntry[]> {
  // Encode per segment: HF rejects an url-encoded slash in the repo name (400).
  const repoPath = repoId.split('/').map(encodeURIComponent).join('/')
  const res = await fetch(HF_API + '/models/' + repoPath + '/tree/main?recursive=true', { headers: hfHeaders(token) })
  if (!res.ok) throw new Error(await hfError(res))
  const raw = (await res.json()) as { type?: unknown; path?: unknown; size?: unknown; lfs?: { size?: unknown } | null }[]
  return raw.map((e) => {
    // Weights are LFS files: HF reports the real size in lfs.size (top-level size matches for these repos, prefer lfs).
    const size = numOrNull(e.lfs?.size) ?? numOrNull(e.size)
    return {
      type: e.type === 'directory' ? 'directory' as const : 'file' as const,
      path: typeof e.path === 'string' ? e.path : '',
      ...(size !== null ? { size } : {}),
    }
  })
}

const compactCountFmt = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 })

/** Compact count via Intl: 950 -> "950", 52083 -> "52.1K", 644317 -> "644.3K", 2.5e6 -> "2.5M". */
export function formatCount(n: number): string {
  return compactCountFmt.format(n)
}

export async function hfWhoAmI(token: string): Promise<string | null> {
  const res = await fetch(HF_API + '/whoami-v2', { headers: hfHeaders(token) })
  if (res.status === 401) return null
  if (!res.ok) throw new Error(await hfError(res))
  try {
    const body = (await res.json()) as { name?: unknown }
    return typeof body?.name === 'string' ? body.name : null
  } catch {
    return null
  }
}

export interface Paginated<T> {
  rows: T[]
  page: number
  totalPages: number
}

/** Slice one UI page out of a list, clamping the requested page into range. */
export function paginate<T>(items: readonly T[], page: number, pageSize: number): Paginated<T> {
  const totalPages = Math.max(1, Math.ceil(items.length / pageSize))
  const clamped = Math.min(Math.max(1, page), totalPages)
  return { rows: items.slice((clamped - 1) * pageSize, clamped * pageSize), page: clamped, totalPages }
}

export function repoSize(tree: HfTreeEntry[]): number {
  return tree.reduce((sum, e) => (e.type === 'file' ? sum + (e.size ?? 0) : sum), 0)
}

export function formatBytes(n: number): string {
  if (n <= 0) return '0 B'
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = n
  let idx = 0
  while (value >= 1000 && idx < units.length - 1) {
    value /= 1000
    idx++
  }
  if (idx >= 3) return `${value.toFixed(1)} ${units[idx]}`
  return `${Math.round(value)} ${units[idx]}`
}

export function isInstalled(repoId: string, installedIds: string[]): boolean {
  const folder = repoId.split('/').pop() ?? ''
  return installedIds.some((id) => {
    const clean = id.replace(/\/+$/, '')
    return clean === folder || clean.endsWith('/' + folder)
  })
}
