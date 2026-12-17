import { isRecord } from './utils'

export const HF_API = 'https://huggingface.co/api'
export const HF_FILTER_TAG = 'exllamav3'
export const HF_TOKEN_KEY = 'exllamawebui.hf.token'
export const EXL3_COLLECTION = 'turboderp/exl3-models'
export const EXL3_COLLECTION_URL = 'https://huggingface.co/collections/turboderp/exl3-models'
const HF_MODEL_EXPANDS =
  '&expand[]=createdAt&expand[]=cardData&expand[]=downloads&expand[]=downloadsAllTime&expand[]=likes&expand[]=tags&expand[]=pipeline_tag&expand[]=lastModified'

/** 'recommended' maps to HF 'downloads' server-side; the client re-ranks by VRAM fit (see sortRecommended). */
export type HfSort = 'recommended' | 'downloads' | 'likes' | 'createdAt' | 'lastModified'

/** Weight formats ExLlamaV3 loads: EXL3 (recommended) or unquantized FP16/BF16. */
export type HfPrecision = 'all' | 'exl3' | 'fp16' | 'bf16'

export interface HfModel {
  id: string
  /** null when HF didn't return the field (unknown, not zero). */
  likes: number | null
  /** Downloads in the last 30 days (HF's `downloads` field). */
  downloads: number | null
  downloadsAllTime: number | null
  createdAt: string | null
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

/** HF tag filters per precision: format tags, or every text-generation model for 'all'. */
function hfTagFilters(precision: HfPrecision): string[] {
  // Bare fp16/bf16 tags cover embeddings, TTS, GGUF, ...: keep text-generation safetensors.
  if (precision === 'fp16' || precision === 'bf16') return [precision, 'text-generation', 'safetensors']
  if (precision === 'exl3') return ['exl3']
  // All: every loadable text-generation model; EXL3 rows are hidden client-side (own chip).
  return ['text-generation', 'safetensors']
}

/** All-format list: drop EXL3 models, they have their own filter chip. */
export function withoutExl3<T extends Pick<HfModel, 'id' | 'tags'>>(models: readonly T[]): T[] {
  return models.filter((m) => !modelPrecisions(m).includes('exl3'))
}

/** Weight formats a model advertises in its HF tags (EXL3 counts bpw tags), for badges and collection filters. */
export function modelPrecisions(model: Pick<HfModel, 'id' | 'tags'>): Exclude<HfPrecision, 'all'>[] {
  const id = model.id.toLowerCase()
  const tags = model.tags.map((tag) => tag.toLowerCase())
  const found: Exclude<HfPrecision, 'all'>[] = []
  if (id.includes('exl3') || tags.some((tag) => tag === 'exl3' || tag === 'exllamav3' || /\d+(?:\.\d+)?bpw/.test(tag))) found.push('exl3')
  if (id.includes('fp16') || tags.some((tag) => tag === 'fp16' || tag === 'float16')) found.push('fp16')
  if (id.includes('bf16') || id.includes('bfloat16') || tags.some((tag) => tag === 'bf16' || tag === 'bfloat16')) found.push('bf16')
  return found
}

export function hfSearchUrl(opts: { q: string; sort: HfSort; precision?: HfPrecision; limit?: number; skip?: number }): string {
  return (
    HF_API +
    '/models?' +
    hfTagFilters(opts.precision ?? 'all').map((tag) => 'filter=' + tag).join('&') +
    '&limit=' +
    (opts.limit ?? 50) +
    (opts.skip ? '&skip=' + opts.skip : '') +
    '&sort=' +
    (opts.sort === 'recommended' ? 'downloads' : opts.sort) +
    '&direction=-1' +
    (opts.q ? '&search=' + encodeURIComponent(opts.q) : '') +
    HF_MODEL_EXPANDS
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
  createdAt?: unknown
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

function mapHfModel(item: RawHfModel): HfModel {
  const tags = strList(item.tags)
  return {
    id: typeof item.id === 'string' ? item.id : '',
    likes: numOrNull(item.likes),
    downloads: numOrNull(item.downloads),
    downloadsAllTime: numOrNull(item.downloadsAllTime),
    createdAt: strOrNull(item.createdAt),
    pipeline_tag: strOrNull(item.pipeline_tag) ?? strOrNull(item.cardData?.pipeline_tag),
    lastModified: strOrNull(item.lastModified),
    license: strOrNull(item.cardData?.license),
    base_model: strOrNull(item.cardData?.base_model),
    tags: [...tags, ...strList(item.cardData?.tags).filter((t) => !tags.includes(t))],
  }
}

export async function hfSearch(opts: { q: string; sort: HfSort; precision?: HfPrecision; limit?: number; skip?: number }, token: string): Promise<HfModel[]> {
  const res = await fetch(hfSearchUrl(opts), { headers: hfHeaders(token) })
  if (!res.ok) throw new Error(await hfError(res))
  const raw = (await res.json()) as RawHfModel[]
  return raw.map(mapHfModel)
}

const collectionCache = new Map<string, Promise<HfModel[]>>()

async function fetchCollectionModels(slug: string): Promise<HfModel[]> {
  // Public collection + public author metadata: never send the user's token, so
  // a fine-grained token without API permissions cannot break the list.
  const collectionUrl = HF_API + '/collections/' + slug.split('/').map(encodeURIComponent).join('/')
  const res = await fetch(collectionUrl)
  if (!res.ok) throw new Error(await hfError(res))
  const body = (await res.json()) as { items?: unknown }
  const entries: { id: string; author: string }[] = []
  for (const raw of Array.isArray(body.items) ? body.items : []) {
    if (!raw || typeof raw !== 'object') continue
    const item = raw as { type?: unknown; id?: unknown; author?: unknown }
    if (item.type !== 'model' || typeof item.id !== 'string' || !item.id.includes('/')) continue
    entries.push({
      id: item.id,
      author: typeof item.author === 'string' && item.author ? item.author : item.id.split('/')[0],
    })
  }
  if (entries.length === 0) return []

  const authors = [...new Set(entries.map((entry) => entry.author))]
  const pages = await Promise.all(
    authors.map(async (author) => {
      const url = HF_API + '/models?author=' + encodeURIComponent(author) + '&limit=1000' + HF_MODEL_EXPANDS
      const modelsRes = await fetch(url)
      if (!modelsRes.ok) throw new Error(await hfError(modelsRes))
      return (await modelsRes.json()) as RawHfModel[]
    }),
  )
  const byId = new Map<string, HfModel>()
  for (const raw of pages.flat()) {
    const model = mapHfModel(raw)
    if (model.id) byId.set(model.id, model)
  }
  return entries.flatMap((entry) => {
    const model = byId.get(entry.id)
    return model ? [model] : []
  })
}

/** Models in the collection, full metadata, in collection order. Cached per slug for the session. */
export function hfCollectionModels(slug: string): Promise<HfModel[]> {
  const cached = collectionCache.get(slug)
  if (cached) return cached
  const pending = fetchCollectionModels(slug).catch((e: unknown) => {
    collectionCache.delete(slug)
    throw e
  })
  collectionCache.set(slug, pending)
  return pending
}

/** Client-side search + sort for collection models (recommended seeds by downloads; fit re-rank follows). */
export function filterCollectionModels(models: readonly HfModel[], q: string, sort: HfSort, precision: HfPrecision = 'all'): HfModel[] {
  const query = q.trim().toLowerCase()
  const byPrecision = precision === 'all' ? models : models.filter((m) => modelPrecisions(m).includes(precision))
  const filtered = query
    ? byPrecision.filter((m) =>
        [m.id, m.base_model ?? '', m.pipeline_tag ?? '', m.license ?? '', ...m.tags].some((text) =>
          text.toLowerCase().includes(query),
        ),
      )
    : [...byPrecision]
  const sorted = [...filtered]
  if (sort === 'likes') {
    sorted.sort((a, b) => (b.likes ?? -1) - (a.likes ?? -1))
  } else if (sort === 'createdAt' || sort === 'lastModified') {
    sorted.sort((a, b) => {
      const ta = Date.parse(a[sort] ?? '')
      const tb = Date.parse(b[sort] ?? '')
      return (Number.isFinite(tb) ? tb : 0) - (Number.isFinite(ta) ? ta : 0)
    })
  } else {
    sorted.sort((a, b) => (b.downloads ?? -1) - (a.downloads ?? -1))
  }
  return sorted
}

/** Raw config.json of a repo revision (architecture metadata), or null when missing/unparsable. */
export async function hfModelConfig(repoId: string, token = '', revision = 'main'): Promise<Record<string, unknown> | null> {
  try {
    const res = await fetch(`https://huggingface.co/${repoId}/resolve/${revision}/config.json`, { headers: hfHeaders(token) })
    if (!res.ok) return null
    const parsed: unknown = JSON.parse(await res.text())
    return isRecord(parsed) ? parsed : null
  } catch {
    return null
  }
}

export async function hfTree(repoId: string, token: string, revision = 'main'): Promise<HfTreeEntry[]> {
  // Encode per segment: HF rejects an url-encoded slash in the repo name (400).
  const repoPath = repoId.split('/').map(encodeURIComponent).join('/')
  const res = await fetch(HF_API + '/models/' + repoPath + '/tree/' + encodeURIComponent(revision) + '?recursive=true', { headers: hfHeaders(token) })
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

const branchCache = new Map<string, Promise<string[]>>()

function branchNameOf(entry: unknown): string | null {
  if (!entry || typeof entry !== 'object' || !('name' in entry)) return null
  const name = entry.name
  return typeof name === 'string' && name !== '' ? name : null
}

async function fetchRepoBranches(repoId: string): Promise<string[]> {
  // Public branch refs: anonymous, like collection metadata, so a restricted token cannot break the picker.
  const repoPath = repoId.split('/').map(encodeURIComponent).join('/')
  const res = await fetch(HF_API + '/models/' + repoPath + '/refs')
  if (!res.ok) throw new Error(await hfError(res))
  const raw = (await res.json()) as { branches?: unknown }
  const branches = Array.isArray(raw.branches) ? raw.branches : []
  return branches.flatMap((entry) => {
    const name = branchNameOf(entry)
    return name !== null && name !== 'main' ? [name] : []
  })
}

/** Non-main branch names of a public repo (quant branches for turboderp EXL3 repos), cached per repo. */
export function hfRefs(repoId: string): Promise<string[]> {
  const cached = branchCache.get(repoId)
  if (cached) return cached
  const pending = fetchRepoBranches(repoId).catch((e: unknown) => {
    branchCache.delete(repoId)
    throw e
  })
  branchCache.set(repoId, pending)
  return pending
}

/** Sort quant branch names by numeric bpw ascending (smallest first); names without bpw follow alphabetically. */
export function sortQuantBranches(names: readonly string[]): string[] {
  const bpw = (name: string): number | null => {
    const match = /(\d+(?:\.\d+)?)\s*bpw/i.exec(name)
    return match ? Number(match[1]) : null
  }
  return [...new Set(names)].sort((a, b) => {
    const ba = bpw(a)
    const bb = bpw(b)
    if (ba !== null && bb !== null && ba !== bb) return ba - bb
    if (ba !== null && bb === null) return -1
    if (ba === null && bb !== null) return 1
    return a.localeCompare(b)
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
