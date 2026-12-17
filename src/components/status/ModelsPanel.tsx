import { memo, useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { Copy, Cpu, Gpu, MemoryStick, Monitor, Power, Star, type LucideIcon, X } from 'lucide-react'
import { ApiError, api, apiJson, describeError, sseData } from '@/api/client'
import type {
  DownloadCancelResponse, DownloadResponse, LoadOptionField, LoadOptionsSchemaResponse, ModelCard, ModelList, ModelLoadConfigResponse, ModelPropsResponse, ModelStartupResponse, StatusResponse,
} from '@/api/types'
import { useAdminGate, useApp } from '@/appContext'
import JsonView from '@/components/JsonView'
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from '@/components/ui/alert-dialog'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog'
import { Accordion, AccordionContent, AccordionItem, AccordionTrigger } from '@/components/ui/accordion'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyDescription, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'
import { Spinner } from '@/components/ui/spinner'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Field, FieldDescription, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Progress } from '@/components/ui/progress'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import { boolDefaultValue, numericText, scalarText } from '@/lib/defaultText'
import {
  EXL3_COLLECTION, EXL3_COLLECTION_URL, filterCollectionModels, formatBytes, formatCount, HF_TOKEN_KEY, hfCollectionModels, hfModelConfig, hfRefs, hfSearch, hfTree, hfWhoAmI, isInstalled, modelPrecisions, paginate, repoSize, sortQuantBranches, withoutExl3,
} from '@/lib/hf'
import type { ArchitectureInfo } from '@/lib/specs'
import type { HfModel, HfPrecision, HfSort } from '@/lib/hf'
import { buildLoadBody, effectiveLoadOptions, humanizeFieldLabel, isIncompleteModelError, parseLoadEvent, validateContextSizes } from '@/lib/loadOptions'
import { architectureFromConfig, contextFitForBytes, detectGpuName, fitDetailsForBytes, fitForModelBytes, formatGiB, GIB, knownVramGbForGpu, kvBytesPerToken, machineSpecsFromRuntime, memoryBudget, sortRecommended, WEIGHT_OVERHEAD } from '@/lib/specs'
import { loadStarred, saveStarred, startupStarred } from '@/lib/starred'
import { syncStartupModel } from '@/lib/startup'
import { announceModelChange, RUNTIME_SPECS } from '@/settings'

const MACHINE_SPECS = machineSpecsFromRuntime(RUNTIME_SPECS)

const COMPLETED_DOWNLOADS_KEY = 'exllamawebui.completedDownloads.v1'
const LEGACY_COMPLETED_DOWNLOADS_KEY = 'exllamawebui.completedDownloads'
const ATTEMPTED_DOWNLOADS_KEY = 'exllamawebui.attemptedDownloads.v1'
function loadIdList(key: string, legacyKey?: string): string[] {
  try {
    const raw = localStorage.getItem(key) ?? (legacyKey ? localStorage.getItem(legacyKey) : null)
    const p: unknown = JSON.parse(raw ?? '[]')
    return Array.isArray(p) ? p.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}
function saveIdList(key: string, ids: string[]) {
  try {
    localStorage.setItem(key, JSON.stringify(ids))
  } catch {
    // storage unavailable
  }
}
function matchesFolder(entry: string, folder: string): boolean {
  return entry === folder || entry.endsWith('/' + folder)
}
// Active download survives SPA navigation (ModelsPanel unmounts on route change):
// module-level store read via useSyncExternalStore in HfBrowser.
let activeDownloadRepoId: string | null = null
let downloadCancelling = false
let downloadCancelRequested = false
const downloadListeners = new Set<() => void>()
function setActiveDownload(repoId: string | null) {
  activeDownloadRepoId = repoId
  downloadCancelling = false
  downloadCancelRequested = false
  for (const l of downloadListeners) l()
}
function setDownloadCancelling(cancelling: boolean) {
  downloadCancelling = cancelling
  for (const l of downloadListeners) l()
}
function subscribeActiveDownload(cb: () => void): () => void {
  downloadListeners.add(cb)
  return () => {
    downloadListeners.delete(cb)
  }
}
function getActiveDownloadSnapshot(): string | null {
  return activeDownloadRepoId
}
function getDownloadCancellingSnapshot(): boolean {
  return downloadCancelling
}
const PAGE_SIZE = 20
const MAX_RECOMMENDED_CHUNKS = 4
const UNSET = 'unset'

/** Context fields promoted out of the collapsible groups into always-visible essentials. */
const ESSENTIAL_CONTEXT_FIELDS = ['max_seq_len', 'cache_size']

/** Plain-language titles/blurb for the backend's load-options groups (keyed by backend group name). */
const GROUP_META: Record<string, { title: string; blurb: string }> = {
  'Context and cache': {
    title: 'Context length & cache',
    blurb: 'Cache mode, batching, and chunking details. The main context size settings are shown above.',
  },
  'GPU placement': {
    title: 'GPUs & splitting the model',
    blurb: 'How the model is spread across graphics cards. Only relevant with more than one GPU.',
  },
  'Memory and offload': {
    title: 'Running with less VRAM (CPU offload)',
    blurb: 'Move parts of the model to system RAM so bigger models fit on smaller graphics cards. Slower, but lets you run models that otherwise do not fit.',
  },
  RoPE: {
    title: 'Context scaling (RoPE)',
    blurb: 'Leave unset unless this model specifically needs a different context scaling.',
  },
  Vision: {
    title: 'Vision (images)',
    blurb: 'Only for models that can see images.',
  },
  'Prompt template': {
    title: 'Chat template',
    blurb: 'How messages are formatted for this model. Auto-detection from the model usually just works.',
  },
  'Reasoning and tool calls': {
    title: 'Thinking & tool calls',
    blurb: 'Controls thinking blocks and function/tool calling produced by the model.',
  },
  'Sampling and warmup': {
    title: 'Sampling defaults & warmup',
    blurb: 'Generation defaults used when a request does not specify its own sampling values.',
  },
  'Draft model': {
    title: 'Draft model (faster generation)',
    blurb: 'Speculative decoding with a small second model. Advanced: leave unset unless you know your setup.',
  },
}

function flatKey(section: string, name: string): string {
  return section === 'draft_model' ? `draft_model.${name}` : name
}

function provenance(field: LoadOptionField, loadConfig: ModelLoadConfigResponse | null): string {
  const sources = loadConfig?.sources ?? {}
  const candidates: unknown[] = [sources[field.name]]
  const draftSources = sources['draft_model']
  if (draftSources && typeof draftSources === 'object') candidates.push((draftSources as Record<string, unknown>)[field.name])
  const source = candidates.find((c) => typeof c === 'string')
  if (source === 'tabby_config.yml') return "from the model's tabby_config.yml"
  if (source === 'use_as_default') return 'from config.yml use_as_default'
  if (typeof source === 'string' && source) return `source: ${source}`
  return `backend default: ${field.default === undefined ? '' : String(field.default)}`
}

export default function ModelsPanel({ status }: { status: StatusResponse | null }) {
  const { isAdmin, refreshModel } = useApp()
  const { gate } = useAdminGate()
  const [models, setModels] = useState<string[]>([])
  const [attemptedDownloads, setAttemptedDownloads] = useState<string[]>(() => loadIdList(ATTEMPTED_DOWNLOADS_KEY))
  const [completedDownloads, setCompletedDownloads] = useState<string[]>(() =>
    loadIdList(COMPLETED_DOWNLOADS_KEY, LEGACY_COMPLETED_DOWNLOADS_KEY),
  )
  const recordAttempted = (id: string) => {
    const attempted = loadIdList(ATTEMPTED_DOWNLOADS_KEY)
    if (attempted.includes(id)) return
    const next = [...attempted, id]
    saveIdList(ATTEMPTED_DOWNLOADS_KEY, next)
    setAttemptedDownloads(next)
  }
  const recordCompleted = (id: string) => {
    const completed = loadIdList(COMPLETED_DOWNLOADS_KEY, LEGACY_COMPLETED_DOWNLOADS_KEY)
    if (!completed.includes(id)) {
      const next = [...completed, id]
      saveIdList(COMPLETED_DOWNLOADS_KEY, next)
      setCompletedDownloads(next)
    }
    const attempted = loadIdList(ATTEMPTED_DOWNLOADS_KEY)
    if (attempted.includes(id)) {
      const next = attempted.filter((x) => x !== id)
      saveIdList(ATTEMPTED_DOWNLOADS_KEY, next)
      setAttemptedDownloads(next)
    }
  }
  const recordCancelled = (id: string) => {
    const attempted = loadIdList(ATTEMPTED_DOWNLOADS_KEY)
    if (!attempted.includes(id)) return
    const next = attempted.filter((x) => x !== id)
    saveIdList(ATTEMPTED_DOWNLOADS_KEY, next)
    setAttemptedDownloads(next)
  }
  const [drafts, setDrafts] = useState<string[]>([])
  const [filter, setFilter] = useState('')
  const [settingsQuery, setSettingsQuery] = useState('')
  const [openGroups, setOpenGroups] = useState<string[]>([])
  const [selected, setSelected] = useState('')
  const [starred, setStarred] = useState<string[]>(loadStarred)
  const [startupModel, setStartupModel] = useState<string | null>(null)
  const [current, setCurrent] = useState<ModelCard | null>(null)
  const [propsRes, setPropsRes] = useState<ModelPropsResponse | null>(null)
  const [schema, setSchema] = useState<LoadOptionsSchemaResponse | null>(null)
  const [loadConfig, setLoadConfig] = useState<ModelLoadConfigResponse | null>(null)
  const [edits, setEdits] = useState<Record<string, unknown | undefined>>({})
  const [rawEdits, setRawEdits] = useState<Record<string, string>>({})
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [draftSel, setDraftSel] = useState<string>(UNSET)
  const [progress, setProgress] = useState<{ value: number; label: string } | null>(null)
  const [loading, setLoading] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [reloadPending, setReloadPending] = useState(false)
  const reloadTimer = useRef<number | null>(null)
  const [configError, setConfigError] = useState<string | null>(null)
  const [yaml, setYaml] = useState('')
  const [yamlParsed, setYamlParsed] = useState<Record<string, unknown> | null>(null)
  const [yamlParsedFor, setYamlParsedFor] = useState<string | null>(null)
  const [yamlError, setYamlError] = useState<string | null>(null)
  const [unloadOpen, setUnloadOpen] = useState(false)
  const [listsLoading, setListsLoading] = useState(true)
  const [schemaLoading, setSchemaLoading] = useState(true)
  const requestedFor = useRef('')

  const fetchLists = useCallback(async () => {
    try {
      const [m, d] = await Promise.all([
        apiJson<ModelList>('/v1/model/list'),
        apiJson<ModelList>('/v1/model/draft/list').catch(() => ({ data: [] as ModelCard[] })),
      ])
      setModels(m.data.map((x) => x.id))
      setDrafts(d.data.map((x) => x.id))
    } catch (e) {
      setConfigError(describeError(e))
    }
    let loadedId: string | undefined
    try {
      const loaded = await apiJson<ModelCard>('/v1/model')
      loadedId = loaded.id
      setCurrent(loaded)
    } catch {
      setCurrent(null)
    }
    // A model that is loaded is complete, so any remembered failed attempt is
    // stale browser state (e.g. the download finished after the tab closed).
    if (loadedId) {
      const attempted = loadIdList(ATTEMPTED_DOWNLOADS_KEY)
      const next = attempted.filter((a) => !matchesFolder(a, loadedId))
      if (next.length !== attempted.length) {
        saveIdList(ATTEMPTED_DOWNLOADS_KEY, next)
        setAttemptedDownloads(next)
      }
    }
    try {
      setPropsRes(await apiJson<ModelPropsResponse>('/props'))
    } catch {
      setPropsRes(null)
    }
    setListsLoading(false)
  }, [])

  useEffect(() => {
    if (!isAdmin) return
    void fetchLists()
    void apiJson<LoadOptionsSchemaResponse>('/v1/model/load_options')
      .then(setSchema)
      .catch((e) => setConfigError(describeError(e)))
      .finally(() => setSchemaLoading(false))
    void syncStartupModel()
      .then(setStartupModel)
      .catch(() => {})
  }, [isAdmin, fetchLists])

  const selectModel = useCallback(
    async (name: string) => {
      requestedFor.current = name
      setSelected(name)
      setEdits({})
      setRawEdits({})
      setFieldErrors({})
      setLoadConfig(null)
      setConfigError(null)
      setYaml('')
      setYamlParsed(null)
      setYamlParsedFor(null)
      setYamlError(null)
      setDraftSel(UNSET)
      if (!name || !isAdmin) return
      try {
        const cfg = await apiJson<ModelLoadConfigResponse>(`/v1/model/load_config?model_name=${encodeURIComponent(name)}`)
        setLoadConfig(cfg)
        const flat: Record<string, unknown> = {}
        const draftFlat: Record<string, unknown> | undefined =
          cfg.settings.draft_model && typeof cfg.settings.draft_model === 'object'
            ? (cfg.settings.draft_model as Record<string, unknown>)
            : undefined
        for (const [k, v] of Object.entries(cfg.settings)) {
          if (k !== 'draft_model') flat[k] = v
        }
        if (draftFlat) {
          for (const [dk, dv] of Object.entries(draftFlat)) flat[`draft_model.${dk}`] = dv
          const dn = draftFlat.draft_model_name
          if (typeof dn === 'string' && dn) setDraftSel(dn)
        }
        setEdits(flat)
        const raw: Record<string, string> = {}
        for (const g of schema?.groups ?? []) {
          for (const f of g.fields) {
            const key = flatKey(g.section, f.name)
            const v = flat[key]
            if (v !== undefined && (f.type === 'list' || f.type === 'json')) {
              raw[key] = typeof v === 'string' ? v : JSON.stringify(v)
            }
          }
        }
        setRawEdits(raw)
        setYaml(cfg.yaml ?? '')
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) {
          // No saved config: form starts from schema defaults; path can still be loaded.
          setLoadConfig(null)
        } else {
          setConfigError(describeError(e))
        }
      }
    },
    [isAdmin, schema],
  )

  useEffect(() => {
    if (!filter || filter === requestedFor.current) return
    const t = setTimeout(() => void selectModel(filter), 350)
    return () => clearTimeout(t)
  }, [filter, selectModel])

  // Default to the loaded model (or the first installed one) so the form's
  // Load/Save buttons are usable without first clicking a model row.
  useEffect(() => {
    if (selected || requestedFor.current) return
    const target = current?.id ?? models[0]
    if (target) void selectModel(target)
  }, [current, models, selected, selectModel])

  const effectiveOptions = useCallback((): Record<string, unknown> => {
    const inherited = loadConfig?.settings ?? {}
    const draftInherited =
      inherited.draft_model && typeof inherited.draft_model === 'object'
        ? (inherited.draft_model as Record<string, unknown>)
        : undefined
    return effectiveLoadOptions({ settings: inherited, draftSettings: draftInherited }, edits)
  }, [loadConfig, edits])

  // After a load/unload failure the backend may be in a partially-loaded state;
  // restart the UI shortly after showing the error so stale state clears.
  const cancelScheduledReload = () => {
    if (reloadTimer.current !== null) {
      window.clearTimeout(reloadTimer.current)
      reloadTimer.current = null
    }
    setReloadPending(false)
  }
  const scheduleReloadAfterError = () => {
    if (reloadTimer.current !== null) return
    setReloadPending(true)
    reloadTimer.current = window.setTimeout(() => window.location.reload(), 3000)
  }

  useEffect(() => {
    return () => {
      if (reloadTimer.current !== null) window.clearTimeout(reloadTimer.current)
    }
  }, [])

  const doLoad = async () => {
    if (!selected) return
    cancelScheduledReload()
    setLoadError(null)
    setProgress({ value: 0, label: `Loading ${selected}…` })
    setLoading(true)
    try {
      const body = buildLoadBody(selected, effectiveOptions())
      const res = await api('/v1/model/load', { method: 'POST', body })
      for await (const data of sseData(res)) {
        if (data === '[DONE]') break
        const ev = parseLoadEvent(data)
        const pct = ev.modules && ev.module != null && ev.modules > 0 ? Math.round((100 * ev.module) / ev.modules) : 0
        const label =
          ev.model_type === 'warmup'
            ? `Warming up: step ${ev.module ?? '?'}/${ev.modules ?? '?'}`
            : `Loading ${ev.model_type ?? 'model'} model: ${ev.module ?? '?'}/${ev.modules ?? '?'} modules`
        setProgress({ value: pct, label })
      }
      announceModelChange()
      toast.success(`Loaded ${selected}`)
      await fetchLists()
      await refreshModel()
    } catch (e) {
      const msg = describeError(e)
      setLoadError(msg)
      toast.error(msg)
      // Only missing-weight evidence means the download is incomplete; VRAM/template/config
      // failures leave the model's installed state alone.
      if (isIncompleteModelError(msg)) recordAttempted(selected)
      scheduleReloadAfterError()
    } finally {
      setLoading(false)
    }
  }

  const doUnload = async (clearCache = false) => {
    cancelScheduledReload()
    setUnloadOpen(false)
    try {
      await api(`/v1/model/unload${clearCache ? '?clear_cache=true' : ''}`, { method: 'POST', body: {} })
      announceModelChange()
      toast.success(clearCache ? 'Model unloaded and cache cleared' : 'Model unloaded')
      await fetchLists()
      await refreshModel()
    } catch (e) {
      const msg = describeError(e)
      setLoadError(msg)
      toast.error(msg)
      scheduleReloadAfterError()
    }
  }

  const doSave = async () => {
    if (!selected) return
    try {
      const r = await apiJson<{ model_name: string; backup?: string | null; removed?: boolean }>('/v1/model/load_config/save', {
        method: 'POST',
        body: { model_name: selected, settings: effectiveOptions() },
      })
      const extra = r.backup ? ` (backup: ${r.backup})` : r.removed ? ' (file removed)' : ''
      toast.success(`Saved${extra}`)
      // Refresh loadConfig/edits from what was just saved (also creates the
      // config baseline for models that had none).
      await selectModel(selected)
    } catch (e) {
      toast.error(describeError(e))
    }
  }

  const parseYaml = async () => {
    setYamlError(null)
    setYamlParsed(null)
    try {
      const r = await apiJson<{ settings: Record<string, unknown> }>('/v1/model/load_config/parse', { method: 'POST', body: { yaml } })
      setYamlParsed(r.settings)
      setYamlParsedFor(yaml)
    } catch (e) {
      setYamlError(describeError(e))
      setYamlParsedFor(null)
    }
  }

  const saveYaml = async () => {
    if (!selected) return
    try {
      await api('/v1/model/load_config/save', { method: 'POST', body: { model_name: selected, yaml } })
      toast.success('Saved YAML load config')
    } catch (e) {
      toast.error(describeError(e))
    }
  }

  const toggleStar = async (name: string) => {
    const next = starred.includes(name) ? starred.filter((s) => s !== name) : [...starred, name]
    setStarred(next)
    saveStarred(next)
    try {
      const r = await apiJson<ModelStartupResponse>('/v1/model/startup', {
        method: 'POST',
        body: { model_name: startupStarred(next) },
      })
      setStartupModel(r.model_name)
    } catch (e) {
      toast.error(`Could not update startup model: ${describeError(e)}`)
    }
  }

  const setEdit = (key: string, value: unknown | undefined) => {
    setEdits((prev) => {
      const next = { ...prev }
      if (value === undefined) next[key] = undefined
      else next[key] = value
      return next
    })
  }

  const clearField = (key: string) => {
    setEdit(key, undefined)
    setRawEdits((prev) => ({ ...prev, [key]: '' }))
    setFieldErrors((prev) => {
      const next = { ...prev }
      delete next[key]
      return next
    })
  }

  const handleRawField = (field: LoadOptionField, key: string, raw: string) => {
    setRawEdits((prev) => ({ ...prev, [key]: raw }))
    if (raw.trim() === '') {
      setEdit(key, undefined)
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
      return
    }
    if (field.type === 'list') {
      const parts = raw.split(',').map((s) => s.trim()).filter((s) => s.length > 0)
      const nums = parts.map(Number)
      if (nums.some((n) => Number.isNaN(n) || !Number.isInteger(n))) {
        setFieldErrors((prev) => ({ ...prev, [key]: 'Integers only, comma-separated' }))
        setEdit(key, undefined)
        return
      }
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
      setEdit(key, nums)
      return
    }
    try {
      const parsed = JSON.parse(raw) as unknown
      setFieldErrors((prev) => {
        const next = { ...prev }
        delete next[key]
        return next
      })
      setEdit(key, parsed)
    } catch (e) {
      setFieldErrors((prev) => ({ ...prev, [key]: `Invalid JSON: ${e instanceof Error ? e.message : String(e)}` }))
      setEdit(key, undefined)
    }
  }

  const effectiveInvalidIds = attemptedDownloads.filter(
    (a) => !completedDownloads.includes(a) && !(current && matchesFolder(a, current.id)),
  )
  const filtered = models.filter((m) => m.toLowerCase().includes(filter.toLowerCase()))
  const sorted = [...filtered].sort((a, b) => Number(starred.includes(b)) - Number(starred.includes(a)))
  const hasFieldErrors = Object.keys(fieldErrors).length > 0
  const yamlSaveEnabled = yamlParsedFor !== null && yaml === yamlParsedFor
  const settingsQ = settingsQuery.trim().toLowerCase()
  const contextGroup = schema?.groups.find((g) => g.name === 'Context and cache') ?? null
  const contextSection = contextGroup?.section ?? 'model'
  const fieldMatches = (f: LoadOptionField) =>
    !settingsQ || [f.name, humanizeFieldLabel(f.name), f.description ?? ''].some((s) => s.toLowerCase().includes(settingsQ))
  const visibleEssentialFields = contextGroup
    ? contextGroup.fields.filter((f) => ESSENTIAL_CONTEXT_FIELDS.includes(f.name) && fieldMatches(f))
    : []
  const contextWarning = validateContextSizes(
    edits[flatKey(contextSection, 'max_seq_len')],
    edits[flatKey(contextSection, 'cache_size')],
  )
  const selectedFolder = selected ? (selected.split(/[\\/]/).pop() ?? selected) : ''
  const [kvFor, setKvFor] = useState<{ folder: string; params: { layers: number; kvHeads: number; headDim: number; maxContext: number | null } | null } | null>(null)
  useEffect(() => {
    if (!selectedFolder) return
    let alive = true
    void (async () => {
      let params: { layers: number; kvHeads: number; headDim: number; maxContext: number | null } | null = null
      try {
        const res = await fetch(`https://huggingface.co/api/models?search=${encodeURIComponent(selectedFolder)}&limit=20`)
        if (res.ok) {
          const list = (await res.json()) as { id?: unknown }[]
          const repo = list.find((m) => typeof m.id === 'string' && m.id.split('/').pop() === selectedFolder)
          if (repo && typeof repo.id === 'string') {
            const cres = await fetch(`https://huggingface.co/${repo.id}/raw/main/config.json`)
            if (cres.ok) {
              const cfg = (await cres.json()) as Record<string, unknown>
              const tc = (typeof cfg.text_config === 'object' && cfg.text_config !== null ? cfg.text_config : cfg) as Record<string, unknown>
              const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v > 0 ? v : null)
              const layers = num(tc.num_hidden_layers)
              const kvHeads = num(tc.num_key_value_heads)
              let headDim = num(tc.head_dim)
              if (headDim === null) {
                const h = num(tc.hidden_size)
                const a = num(tc.num_attention_heads)
                headDim = h !== null && a !== null ? h / a : null
              }
              if (layers !== null && kvHeads !== null && headDim !== null) {
                params = { layers, kvHeads, headDim, maxContext: num(tc.max_position_embeddings) ?? num(cfg.max_position_embeddings) }
              }
            }
          }
        }
      } catch {
        // best effort: no KV estimate available
      }
      if (alive) setKvFor({ folder: selectedFolder, params })
    })()
    return () => {
      alive = false
    }
  }, [selectedFolder])
  const modelKvParams = kvFor !== null && kvFor.folder === selectedFolder ? kvFor.params : null
  const maxSeqEdit = edits[flatKey(contextSection, 'max_seq_len')]
  const cacheEdit = edits[flatKey(contextSection, 'cache_size')]
  const effectiveCacheTokens =
    typeof cacheEdit === 'number'
      ? cacheEdit
      : typeof maxSeqEdit === 'number' && maxSeqEdit > 0
        ? maxSeqEdit
        : maxSeqEdit === -1
          ? modelKvParams?.maxContext ?? null
          : 4096
  const cacheBytes = modelKvParams && effectiveCacheTokens !== null ? kvBytesPerToken(modelKvParams.layers, modelKvParams.kvHeads, modelKvParams.headDim, edits[flatKey(contextSection, 'cache_mode')]) : null
  const estCacheBytes = cacheBytes !== null && effectiveCacheTokens !== null ? effectiveCacheTokens * cacheBytes : null
  const gpuUsable = memoryBudget(MACHINE_SPECS.vramBytes, MACHINE_SPECS.ramBytes).gpuUsableBytes
  const cacheOverBudget = estCacheBytes !== null && gpuUsable !== null && estCacheBytes > gpuUsable
  const cacheHardwareWarning =
    estCacheBytes !== null && gpuUsable !== null && estCacheBytes > gpuUsable * 0.5
      ? cacheOverBudget
        ? `Cache alone needs ~${formatGiB(estCacheBytes)} GB VRAM, more than your GPU budget (~${formatGiB(gpuUsable)} GB). Reduce Max seq len / Cache size, set Cache mode to Q8 (Context length & cache group), or set CPU MoE offload layers (Running with less VRAM group).`
        : `Cache will use ~${formatGiB(estCacheBytes)} GB of your ~${formatGiB(gpuUsable)} GB GPU budget. If the model still does not fit, set CPU MoE offload layers in the Running with less VRAM group.`
      : null
  const essentialDescription = (f: LoadOptionField): string => {
    const base = [f.description ?? '', provenance(f, loadConfig)].filter(Boolean).join(' · ')
    if (f.name === 'max_seq_len') {
      return `${base} Balanced starting point: 16384 tokens. Use 4096 for light use, or 32768 and up for long conversations (needs more VRAM for the cache).`
    }
    if (f.name === 'cache_size') {
      return `${base} Example valid pair: Max seq len 16384 with Cache size 16384. Leave Cache size unset to match Max seq len.`
    }
    return base
  }
  const visibleGroups = (schema?.groups ?? [])
    .map((g) => ({
      group: g,
      fields: g.fields.filter(
        (f) => !(g === contextGroup && ESSENTIAL_CONTEXT_FIELDS.includes(f.name)) && fieldMatches(f),
      ),
    }))
    .filter((x) => x.fields.length > 0)
  const effectiveOpenGroups = settingsQ ? visibleGroups.map((x) => x.group.name) : openGroups

  return (
    <div className="flex flex-col gap-4">
      {configError ? (
        <Alert variant="destructive">
          <AlertTitle>Could not load model data</AlertTitle>
          <AlertDescription className="whitespace-pre-wrap">{configError}</AlertDescription>
        </Alert>
      ) : null}
      {loadError ? (
        <Alert variant="destructive">
          <AlertTitle>Model load/unload failed</AlertTitle>
          <AlertDescription className="whitespace-pre-wrap">
            {loadError}
            {reloadPending ? ' Restarting the UI…' : ''}
          </AlertDescription>
        </Alert>
      ) : null}

      {!isAdmin ? (
        <Alert>
          <AlertTitle>Admin key required</AlertTitle>
          <AlertDescription>Admin key required to load models.</AlertDescription>
        </Alert>
      ) : (
        <>
      <Card>
        <CardHeader className="flex flex-row items-center justify-between">
          <CardTitle>Current model</CardTitle>
          <Button type="button" variant="destructive" size="sm" {...gate} disabled={gate.disabled || !current} onClick={() => setUnloadOpen(true)}>
            <Power data-icon="inline-start" />
            Unload model
          </Button>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <p className="flex flex-wrap items-center gap-1 text-sm">
            <strong>{current?.id ?? 'none loaded'}</strong>
            {current ? (
              <Button
                type="button"
                variant="ghost"
                size="icon-xs"
                aria-label="Copy model ID"
                title="Copy model ID"
                onClick={() => {
                  void navigator.clipboard
                    .writeText(current.id)
                    .then(() => toast.success('Copied model ID'))
                    .catch(() => toast.error('Copy failed'))
                }}
              >
                <Copy />
              </Button>
            ) : null}
            {propsRes?.model_path ? <span className="min-w-0 break-all">· path: {propsRes.model_path}</span> : null}
            {propsRes?.default_generation_settings?.n_ctx != null ? <span className="shrink-0">· n_ctx: {propsRes.default_generation_settings.n_ctx}</span> : null}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Load a model</CardTitle>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end gap-2">
            <Field className="min-w-64 flex-1">
              <FieldLabel htmlFor="model-search-input">Search / model path</FieldLabel>
              <Input
                id="model-search-input"
                name="model-search"
                autoComplete="off"
                value={filter}
                placeholder="Filter models, or type a path…"
                onChange={(e) => {
                  setFilter(e.target.value)
                  setSelected(e.target.value)
                }}
              />
            </Field>
            <Button variant="outline" onClick={() => void fetchLists()}>
              Refresh list
            </Button>
          </div>
          <div className="flex max-h-56 flex-col gap-1 overflow-auto" aria-busy={listsLoading}>
            {listsLoading && models.length === 0
              ? Array.from({ length: 3 }).map((_, i) => <Skeleton key={i} className="h-8 w-full shrink-0" />)
              : null}
            {sorted.map((m) => (
              <div key={m} className="flex items-center gap-1">
                <Button variant="ghost" size="icon-sm" aria-label={`Star ${m}`} onClick={() => void toggleStar(m)}>
                  <Star aria-hidden="true" className={starred.includes(m) ? 'fill-current' : undefined} />
                </Button>
                <Button
                  variant={selected === m ? 'secondary' : 'ghost'}
                  className="min-w-0 flex-1 justify-start truncate"
                  onClick={() => {
                    setFilter(m)
                    void selectModel(m)
                  }}
                >
                  {m}
                </Button>
                {current?.id === m ? <Badge>loaded</Badge> : null}
                {startupModel === m ? <Badge variant="outline">loads on start</Badge> : null}
                {effectiveInvalidIds.some((e) => matchesFolder(e, m)) ? (
                  <Badge className="bg-orange-500 text-white">Incomplete</Badge>
                ) : null}
              </div>
            ))}
            {!listsLoading && sorted.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {models.length === 0
                  ? 'No models installed yet. Add one from Hugging Face below.'
                  : 'No models match (a typed path can still be loaded).'}
              </p>
            ) : null}
          </div>

          <Field className="w-72">
            <FieldLabel>Draft model (optional)</FieldLabel>
            <Select
              value={draftSel}
              onValueChange={(v) => {
                setDraftSel(v)
                setEdit('draft_model.draft_model_name', v === UNSET ? undefined : v)
              }}
            >
              <SelectTrigger className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={UNSET}>None</SelectItem>
                {drafts.map((d) => (
                  <SelectItem key={d} value={d}>
                    {d}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>

          <Tabs defaultValue="form">
            <TabsList>
              <TabsTrigger value="form">Form</TabsTrigger>
              <TabsTrigger value="yaml">YAML</TabsTrigger>
            </TabsList>
            <TabsContent value="form" className="flex flex-col gap-3">
              <Field className="max-w-sm">
                <FieldLabel htmlFor="setting-filter-input">Find a setting</FieldLabel>
                <Input
                  id="setting-filter-input"
                  name="setting-filter"
                  autoComplete="off"
                  value={settingsQuery}
                  placeholder="e.g. context, GPU, cache…"
                  onChange={(e) => setSettingsQuery(e.target.value)}
                />
                <FieldDescription>Essential context settings are shown first; everything else is grouped below.</FieldDescription>
              </Field>
              {schema ? (
                <>
                {visibleEssentialFields.length > 0 ? (
                  <div className="flex flex-col gap-3 rounded-lg border p-3">
                    <div>
                      <p className="text-sm font-medium">Context size</p>
                      <p className="text-sm text-muted-foreground">
                        How much text the model can remember, in tokens. Cache size must be at least Max seq len and a
                        multiple of 256 — or leave Cache size unset to match Max seq len. Bigger context needs more VRAM for
                        the cache.
                      </p>
                    </div>
                    <div className="grid gap-4 sm:grid-cols-2">
                      {visibleEssentialFields.map((f) => {
                        const key = flatKey(contextSection, f.name)
                        if (f.name !== 'max_seq_len' && f.name !== 'cache_size') {
                          return (
                            <LoadFieldControl
                              key={key}
                              field={f}
                              editKey={key}
                              value={edits[key]}
                              raw={rawEdits[key]}
                              error={fieldErrors[key]}
                              description={essentialDescription(f)}
                              onValue={(v) => setEdit(key, v)}
                              onRaw={(raw) => handleRawField(f, key, raw)}
                              onClear={() => clearField(key)}
                            />
                          )
                        }
                        const isCache = f.name === 'cache_size'
                        const fid = `load-${key.replace(/[^a-zA-Z0-9_-]/g, '-')}`
                        const curVal = typeof edits[key] === 'number' ? (edits[key] as number) : null
                        const effectiveMax = typeof maxSeqEdit === 'number' && maxSeqEdit > 0 ? maxSeqEdit : 4096
                        const sliderMin = isCache ? Math.min(262144, Math.max(4096, effectiveMax)) : 4096
                        const sliderVal = Math.min(262144, Math.max(sliderMin, curVal ?? (isCache ? effectiveMax : 4096)))
                        return (
                          <div key={key} className="flex flex-col gap-1.5">
                            <div className="flex items-center gap-1">
                              <label htmlFor={fid} className="text-sm font-medium">
                                {humanizeFieldLabel(f.name)}{' '}
                                <span className="font-mono text-xs font-normal text-muted-foreground">{f.name}</span>
                              </label>
                              {curVal !== null ? (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="size-6"
                                  aria-label={`Clear ${f.name}`}
                                  onClick={() => clearField(key)}
                                >
                                  <X aria-hidden="true" />
                                </Button>
                              ) : null}
                            </div>
                            <div className="flex items-center gap-2">
                              <input
                                id={fid}
                                name={f.name}
                                type="range"
                                min={sliderMin}
                                max={262144}
                                step={256}
                                value={sliderVal}
                                aria-label={`${humanizeFieldLabel(f.name)} slider`}
                                className="min-w-0 flex-1 accent-primary"
                                onChange={(e) => setEdit(key, Number(e.target.value))}
                              />
                              <Input
                                type="number"
                                className="w-28 shrink-0"
                                name={`${f.name}-value`}
                                aria-label={humanizeFieldLabel(f.name)}
                                placeholder="auto"
                                value={curVal ?? ''}
                                onChange={(e) => {
                                  if (e.target.value === '') clearField(key)
                                  else {
                                    const n = Number(e.target.value)
                                    if (Number.isFinite(n)) setEdit(key, n)
                                  }
                                }}
                              />
                            </div>
                            <div className="flex justify-between text-xs text-muted-foreground">
                              <span>{(sliderMin / 1024).toLocaleString()}K tokens</span>
                              <span>262K tokens</span>
                            </div>
                            <p className="text-xs text-muted-foreground">{essentialDescription(f)}</p>
                            {fieldErrors[key] ? <p className="text-xs text-destructive">{fieldErrors[key]}</p> : null}
                          </div>
                        )
                      })}
                    </div>
                    {contextWarning ? (
                      <p className="text-sm text-destructive" role="alert">
                        {contextWarning}
                      </p>
                    ) : null}
                    {cacheHardwareWarning ? (
                      <p
                        className={cacheOverBudget ? 'text-sm text-destructive' : 'text-sm text-orange-600 dark:text-orange-400'}
                        role={cacheOverBudget ? 'alert' : 'status'}
                      >
                        {cacheHardwareWarning}
                      </p>
                    ) : null}
                  </div>
                ) : null}
                <Accordion type="multiple" value={effectiveOpenGroups} onValueChange={setOpenGroups}>
                  {visibleGroups.map(({ group: g, fields }) => {
                    const meta = GROUP_META[g.name]
                    const changed = fields.filter((f) => edits[flatKey(g.section, f.name)] !== undefined).length
                    return (
                    <AccordionItem key={`${g.section}-${g.name}`} value={g.name}>
                      <AccordionTrigger>
                        <span className="flex flex-wrap items-center gap-2">
                          <span>{meta?.title ?? (g.section === 'draft_model' ? `${g.name} (draft model)` : g.name)}</span>
                          <span className="text-xs font-normal text-muted-foreground">{fields.length} settings</span>
                          {changed > 0 ? <Badge variant="secondary">{changed} changed</Badge> : null}
                        </span>
                      </AccordionTrigger>
                      <AccordionContent>
                        {meta ? <p className="mb-3 text-sm text-muted-foreground">{meta.blurb}</p> : null}
                        <div className="flex flex-col gap-4">
                          {fields.map((f) => {
                            const key = flatKey(g.section, f.name)
                            return (
                              <LoadFieldControl
                                key={key}
                                field={f}
                                editKey={key}
                                value={edits[key]}
                                raw={rawEdits[key]}
                                error={fieldErrors[key]}
                                description={[f.description ?? '', provenance(f, loadConfig)].filter(Boolean).join(' · ')}
                                onValue={(v) => setEdit(key, v)}
                                onRaw={(raw) => handleRawField(f, key, raw)}
                                onClear={() => clearField(key)}
                              />
                            )
                          })}
                        </div>
                      </AccordionContent>
                    </AccordionItem>
                    )
                  })}
                </Accordion>
                {settingsQ && visibleGroups.length === 0 && visibleEssentialFields.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No settings match “{settingsQuery}”.</p>
                ) : null}
                </>
              ) : schemaLoading ? (
                <div className="flex flex-col gap-2" aria-label="Loading load options">
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-full" />
                  <Skeleton className="h-10 w-3/4" />
                </div>
              ) : (
                <p className="text-sm text-muted-foreground">Load options unavailable.</p>
              )}
              <div className="flex flex-wrap gap-2">
                <Button
                  disabled={loading || !selected || hasFieldErrors}
                  title={!selected ? 'Select a model first' : hasFieldErrors ? 'Fix the highlighted field errors first' : undefined}
                  onClick={() => void doLoad()}
                >
                  {loading ? 'Loading…' : 'Load'}
                </Button>
                <Button
                  variant="outline"
                  disabled={!selected || loading || hasFieldErrors}
                  title={!selected ? 'Select a model first' : hasFieldErrors ? 'Fix the highlighted field errors first' : undefined}
                  onClick={() => void doSave()}
                >
                  Save load config
                </Button>
              </div>
              <div className="flex min-h-14 flex-col gap-1">
                {progress ? (
                  <>
                    <Progress value={progress.value} />
                    <p className="truncate text-sm text-muted-foreground">{progress.label}</p>
                  </>
                ) : null}
              </div>
            </TabsContent>
            <TabsContent value="yaml" className="flex flex-col gap-3">
              <Textarea rows={10} className="font-mono" value={yaml} onChange={(e) => setYaml(e.target.value)} placeholder="temperature: 0.7" />
              <div className="flex flex-wrap gap-2">
                <Button variant="outline" onClick={() => void parseYaml()}>
                  Parse
                </Button>
                <Button disabled={!yamlSaveEnabled || !selected} title={yamlSaveEnabled ? undefined : 'Parse first, then save without changes'} onClick={() => void saveYaml()}>
                  Save YAML
                </Button>
              </div>
              {yamlError ? (
                <Alert variant="destructive">
                  <AlertTitle>YAML parse failed</AlertTitle>
                  <AlertDescription className="whitespace-pre-wrap">{yamlError}</AlertDescription>
                </Alert>
              ) : null}
              {yamlParsed ? <JsonView value={yamlParsed} /> : null}
            </TabsContent>
          </Tabs>
        </CardContent>
      </Card>
        </>
      )}

      <HfBrowser
        installedIds={models}
        invalidIds={effectiveInvalidIds}
        isAdmin={isAdmin}
        onDownloadStart={recordAttempted}
        onDownloaded={(id) => {
          recordCompleted(id)
          void fetchLists()
        }}
        onDownloadCancelled={recordCancelled}
      />

      <Dialog open={unloadOpen} onOpenChange={setUnloadOpen}>
        <DialogContent showCloseButton={false}>
          <DialogHeader>
            <DialogTitle>Unload the model?</DialogTitle>
            <DialogDescription>
              {(status?.jobs.length ?? 0) > 0 ? 'Unloading the model ends the requests in progress. ' : ''}
              Removing the cache also releases allocator memory and trims the server process; keeping it makes the next load faster.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => void doUnload(false)}>
              Unload model
            </Button>
            <Button variant="destructive" onClick={() => void doUnload(true)}>
              Unload model &amp; remove cache
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  )
}

const relativeTimeFmt = new Intl.RelativeTimeFormat('en', { style: 'narrow', numeric: 'always' })

function relativeTime(iso: string | null): string | null {
  if (!iso) return null
  const t = Date.parse(iso)
  if (Number.isNaN(t)) return null
  const secs = Math.max(0, Math.floor((Date.now() - t) / 1000))
  if (secs < 60) return 'just now'
  const mins = Math.floor(secs / 60)
  if (mins < 60) return relativeTimeFmt.format(-mins, 'minute')
  const hours = Math.floor(mins / 60)
  if (hours < 24) return relativeTimeFmt.format(-hours, 'hour')
  const days = Math.floor(hours / 24)
  if (days < 365) return relativeTimeFmt.format(-days, 'day')
  return relativeTimeFmt.format(-Math.floor(days / 365), 'year')
}

function storedHfToken(): string {
  try {
    return localStorage.getItem(HF_TOKEN_KEY) ?? ''
  } catch {
    return ''
  }
}

interface BranchChoice {
  name: string
  size: number | null | undefined
}

const HfBrowser = memo(function HfBrowser({ installedIds, invalidIds, isAdmin, onDownloadStart, onDownloaded, onDownloadCancelled }: { installedIds: string[]; invalidIds: string[]; isAdmin: boolean; onDownloadStart: (repoId: string) => void; onDownloaded: (repoId: string) => void; onDownloadCancelled: (repoId: string) => void }) {
  const [tokenInput, setTokenInput] = useState(storedHfToken)
  const [hfToken, setHfToken] = useState(storedHfToken)
  const [tokenError, setTokenError] = useState<string | null>(null)
  const [searchParams, setSearchParams] = useSearchParams()
  const initialQ = searchParams.get('q') ?? ''
  const initialSortParam = searchParams.get('sort')
  const [query, setQuery] = useState(initialQ)
  const [debouncedQuery, setDebouncedQuery] = useState(initialQ)
  const [sort, setSort] = useState<HfSort>(() =>
    initialSortParam === 'downloads' || initialSortParam === 'likes' || initialSortParam === 'createdAt' || initialSortParam === 'lastModified'
      ? initialSortParam
      : 'recommended',
  )
  const [collectionOnly, setCollectionOnly] = useState(() => searchParams.get('collection') === '1')
  const initialPrecision = searchParams.get('precision')
  const [precision, setPrecision] = useState<HfPrecision>(
    initialPrecision === 'exl3' || initialPrecision === 'fp16' || initialPrecision === 'bf16' ? initialPrecision : 'all',
  )
  const [nonce, setNonce] = useState(0)
  const [results, setResults] = useState<HfModel[]>([])
  const [loading, setLoading] = useState(true)
  const [searchError, setSearchError] = useState<string | null>(null)
  const [lastPageCount, setLastPageCount] = useState(0)
  const [uiPage, setUiPage] = useState(() => {
    const p = Number(searchParams.get('page'))
    return Number.isFinite(p) && p >= 1 ? Math.floor(p) : 1
  })
  const [chunksFetched, setChunksFetched] = useState(1)
  const [loadingMore, setLoadingMore] = useState(false)
  const [slowBusy, setSlowBusy] = useState(false)
  const [sizes, setSizes] = useState<Record<string, number | null>>({})
  const hfBusy = useSyncExternalStore(subscribeActiveDownload, getActiveDownloadSnapshot)
  const cancelling = useSyncExternalStore(subscribeActiveDownload, getDownloadCancellingSnapshot)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [branches, setBranches] = useState<BranchChoice[] | null>(null)
  const [branchesLoading, setBranchesLoading] = useState(false)
  const [branchesError, setBranchesError] = useState<string | null>(null)
  const [selectedBranch, setSelectedBranch] = useState<string | null>(null)
  const [downloadError, setDownloadError] = useState<string | null>(null)
  const [detectedGpu, setDetectedGpu] = useState<string | null>(null)
  const searchSeq = useRef(0)
  const hfSkipRef = useRef(0)
  const sizesRef = useRef<Record<string, number | null>>({})
  const sizesInFlight = useRef(new Set<string>())
  const branchSizesRef = useRef(new Map<string, number | null>())
  const archCacheRef = useRef(new Map<string, ArchitectureInfo>())
  const [arch, setArch] = useState<ArchitectureInfo | null>(null)

  useEffect(() => {
    const stored = storedHfToken()
    if (!stored) return
    let alive = true
    hfWhoAmI(stored)
      .then((name) => {
        if (!alive || name !== null) return
        try {
          localStorage.removeItem(HF_TOKEN_KEY)
        } catch {
          // storage unavailable
        }
        setHfToken('')
        setTokenInput('')
      })
      .catch(() => {
        // Network failure: keep the stored token.
      })
    return () => {
      alive = false
    }
  }, [])

  useEffect(() => {
    const t = setTimeout(() => setDebouncedQuery(query), 350)
    return () => clearTimeout(t)
  }, [query])

  // Keep HF search/sort/page in the URL (shareable, back/forward-friendly).
  useEffect(() => {
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev)
        if (debouncedQuery) next.set('q', debouncedQuery)
        else next.delete('q')
        if (sort !== 'recommended') next.set('sort', sort)
        else next.delete('sort')
        if (collectionOnly) next.set('collection', '1')
        else next.delete('collection')
        if (precision !== 'all') next.set('precision', precision)
        else next.delete('precision')
        if (uiPage > 1) next.set('page', String(uiPage))
        else next.delete('page')
        return next
      },
      { replace: true },
    )
  }, [debouncedQuery, sort, collectionOnly, precision, uiPage, setSearchParams])

  useEffect(() => {
    let alive = true
    void detectGpuName().then((name) => {
      if (alive) setDetectedGpu(name)
    })
    return () => {
      alive = false
    }
  }, [])

  const detectedVram = knownVramGbForGpu(detectedGpu)
  const effectiveVramBytes = MACHINE_SPECS.vramBytes ?? (detectedVram !== null ? detectedVram * GIB : null)
  const effectiveBudget = memoryBudget(effectiveVramBytes, MACHINE_SPECS.ramBytes)
  const gpuFileBytes = effectiveBudget.gpuUsableBytes !== null ? effectiveBudget.gpuUsableBytes / WEIGHT_OVERHEAD : null
  const totalFileBytes = effectiveBudget.totalUsableBytes !== null ? effectiveBudget.totalUsableBytes / WEIGHT_OVERHEAD : null
  const budgetSummary =
    effectiveBudget.totalUsableBytes === null
      ? null
      : gpuFileBytes !== null
        ? `Models up to ~${formatGiB(gpuFileBytes)} GB fit your GPU${totalFileBytes !== null && totalFileBytes > gpuFileBytes ? `, up to ~${formatGiB(totalFileBytes)} GB with CPU offload` : ''} on this PC. Estimates leave room for context cache.`
        : `Models up to ~${formatGiB(totalFileBytes ?? 0)} GB fit in system RAM on this PC.`
  const specTiles: { icon: LucideIcon; label: string; value: string; sub: string | null }[] = [
    ...(MACHINE_SPECS.gpuName || detectedGpu
      ? [
          {
            icon: Gpu,
            label: 'Graphics card',
            value: MACHINE_SPECS.gpuName ?? detectedGpu ?? '',
            sub: effectiveVramBytes !== null ? `${formatGiB(effectiveVramBytes)} GB VRAM` : null,
          },
        ]
      : []),
    ...(MACHINE_SPECS.cpuName
      ? [
          {
            icon: Cpu,
            label: 'Processor',
            value: MACHINE_SPECS.cpuName,
            sub: MACHINE_SPECS.cores !== null ? `${MACHINE_SPECS.cores} cores` : null,
          },
        ]
      : []),
    ...(MACHINE_SPECS.ramBytes !== null
      ? [{ icon: MemoryStick, label: 'Memory', value: `${formatGiB(MACHINE_SPECS.ramBytes)} GB RAM`, sub: null }]
      : []),
  ]
  // Collection models keep weights on sub-branches, so main has no usable size.
  const pendingSizes = !collectionOnly && results.some((m) => sizes[m.id] === undefined)
  const recommendedNow = collectionOnly ? results : sortRecommended(results, sizes, effectiveBudget)
  const lastRecommendedRef = useRef<HfModel[]>([])
  useEffect(() => {
    if (!collectionOnly && sort === 'recommended' && !pendingSizes) lastRecommendedRef.current = recommendedNow
  }, [collectionOnly, sort, pendingSizes, recommendedNow])
  // Freeze row order while sizes stream in (no jumping rows): keep the last settled
  // Recommended order on screen during later chunk loads instead of flipping back.
  const visibleResults = collectionOnly
    ? results
    : sort !== 'recommended'
      ? results
      : pendingSizes && lastRecommendedRef.current.length > 0
        ? lastRecommendedRef.current.filter((m) => results.some((r) => r.id === m.id))
        : pendingSizes
          ? results
          : recommendedNow
  const busy = loading || pendingSizes
  // Show a loading indication only when work actually takes a while (>400ms), avoiding flashes on fast requests.
  useEffect(() => {
    if (!busy) {
      setSlowBusy(false)
      return
    }
    const t = setTimeout(() => setSlowBusy(true), 400)
    return () => clearTimeout(t)
  }, [busy])
  const { rows: pageRows, page: effectivePage, totalPages } = paginate(visibleResults, uiPage, PAGE_SIZE)
  const pageNumbers: (number | '…')[] = []
  if (totalPages <= 7) {
    for (let i = 1; i <= totalPages; i++) pageNumbers.push(i)
  } else {
    const keep = new Set([1, totalPages, effectivePage - 1, effectivePage, effectivePage + 1].filter((n) => n >= 1 && n <= totalPages))
    let prev = 0
    for (const n of [...keep].sort((a, b) => a - b)) {
      if (prev > 0 && n > prev + 1) pageNumbers.push('…')
      pageNumbers.push(n)
      prev = n
    }
  }

  const fetchSizes = async (list: HfModel[], token: string) => {
    // Absent = not fetched yet; null = fetched but failed/unknown (shown as —, retried next search).
    const toFetch = list.filter(
      (m) => (!(m.id in sizesRef.current) || sizesRef.current[m.id] === null) && !sizesInFlight.current.has(m.id),
    )
    for (let i = 0; i < toFetch.length; i += 6) {
      const batch = toFetch.slice(i, i + 6)
      for (const m of batch) sizesInFlight.current.add(m.id)
      await Promise.all(
        batch.map(async (m) => {
          try {
            const size = repoSize(await hfTree(m.id, token))
            sizesRef.current = { ...sizesRef.current, [m.id]: size }
          } catch {
            sizesRef.current = { ...sizesRef.current, [m.id]: null }
          } finally {
            sizesInFlight.current.delete(m.id)
            setSizes({ ...sizesRef.current })
          }
        }),
      )
    }
  }

  const runSearch = async (q: string, sortVal: HfSort, token: string, skip = 0, append = false) => {
    const seq = ++searchSeq.current
    setLoading(true)
    setLoadingMore(append)
    if (!append) setSearchError(null)
    try {
      let page: HfModel[]
      let rawCount = 0
      if (collectionOnly) {
        page = filterCollectionModels(await hfCollectionModels(EXL3_COLLECTION), q, sortVal, precision)
      } else {
        const raw = await hfSearch({ q, sort: sortVal, precision, limit: 50, ...(skip ? { skip } : {}) }, token)
        rawCount = raw.length
        // Skip counts raw rows: filtered-out EXL3 models must not make the next chunk overlap.
        hfSkipRef.current = skip + raw.length
        page = precision === 'all' ? withoutExl3(raw) : raw
      }
      if (seq !== searchSeq.current) return
      if (!append) lastRecommendedRef.current = []
      setResults((prev) => (append ? [...prev, ...page] : page))
      setLastPageCount(collectionOnly ? 0 : rawCount)
      if (!collectionOnly) void fetchSizes(page, token)
    } catch (e) {
      if (seq !== searchSeq.current) return
      setSearchError(e instanceof Error ? e.message : String(e))
      if (!append) setResults([])
      setLastPageCount(0)
    } finally {
      if (seq === searchSeq.current) {
        setLoading(false)
        setLoadingMore(false)
      }
    }
  }

  useEffect(() => {
    setUiPage(1)
    setChunksFetched(1)
    void runSearch(debouncedQuery, sort, hfToken)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [debouncedQuery, sort, hfToken, nonce, collectionOnly, precision])

  const saveToken = async () => {
    const t = tokenInput.trim()
    setTokenError(null)
    try {
      const name = await hfWhoAmI(t)
      if (name === null) {
        setTokenError('That token was rejected by Hugging Face')
        return
      }
      setHfToken(t)
      try {
        localStorage.setItem(HF_TOKEN_KEY, t)
      } catch {
        // storage unavailable
      }
      toast.success(`Hugging Face token saved as ${name}`)
    } catch (e) {
      setTokenError(e instanceof Error ? e.message : String(e))
    }
  }

  const removeToken = () => {
    setTokenInput('')
    setHfToken('')
    setTokenError(null)
    try {
      localStorage.removeItem(HF_TOKEN_KEY)
    } catch {
      // storage unavailable
    }
  }

  // A closed/reloaded tab aborts the download request; TabbyAPI then cancels and
  // tries to clean up, which can strand a partial folder. Warn before leaving.
  useEffect(() => {
    if (!hfBusy) return
    const handler = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', handler)
    return () => window.removeEventListener('beforeunload', handler)
  }, [hfBusy])

  const doDownload = async (id: string, revision: string | null = null) => {
    setDownloadError(null)
    onDownloadStart(id)
    setActiveDownload(id)
    try {
      await apiJson<DownloadResponse>('/v1/download', {
        method: 'POST',
        body: { repo_id: id, repo_type: 'model', ...(revision ? { revision } : {}), ...(hfToken ? { token: hfToken } : {}) },
      })
      toast.success(revision ? `Downloaded ${id} (${revision})` : `Downloaded ${id}`, {
        description: 'It appears in the installed list above.',
      })
      onDownloaded(id)
    } catch (e) {
      if (downloadCancelRequested) {
        toast.info(`Download cancelled ${id}`, { description: 'Partial files were removed.' })
        onDownloadCancelled(id)
      } else {
        const msg = describeError(e)
        setDownloadError(msg)
        toast.error(msg)
      }
    } finally {
      if (activeDownloadRepoId === id) setActiveDownload(null)
    }
  }

  const cancelDownload = async (id: string) => {
    if (activeDownloadRepoId !== id || downloadCancelling) return
    downloadCancelRequested = true
    setDownloadCancelling(true)
    try {
      await apiJson<DownloadCancelResponse>('/v1/download/cancel', { method: 'POST', body: { repo_id: id } })
    } catch (e) {
      if (activeDownloadRepoId === id) {
        downloadCancelRequested = false
        setDownloadCancelling(false)
      }
      toast.error(describeError(e))
    }
  }

  const goNextPage = () => {
    if (loading) return
    if (effectivePage < totalPages) {
      setUiPage(effectivePage + 1)
    } else if (!collectionOnly && lastPageCount === 50) {
      // At the end of the loaded pool: fetch the next HF chunk and continue onto the next page.
      setUiPage(effectivePage + 1)
      setChunksFetched((c) => c + 1)
      void runSearch(debouncedQuery, sort, hfToken, hfSkipRef.current, true)
    }
  }

  // Recommended: keep pulling HF chunks (up to the cap) until a pageful fits this PC.
  useEffect(() => {
    if (collectionOnly || sort !== 'recommended' || loading || pendingSizes || effectiveBudget.totalUsableBytes === null) return
    if (visibleResults.length >= PAGE_SIZE || lastPageCount < 50 || chunksFetched >= MAX_RECOMMENDED_CHUNKS || results.length === 0) return
    setChunksFetched((c) => c + 1)
    void runSearch(debouncedQuery, sort, hfToken, hfSkipRef.current, true)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sort, loading, pendingSizes, visibleResults.length, lastPageCount, chunksFetched])

  const confirmInvalid = confirmId !== null && isInstalled(confirmId, invalidIds)

  // Download dialog: load the repo's branches on demand, then their sizes so the picker can show fit.
  useEffect(() => {
    if (confirmId === null) {
      setBranches(null)
      setBranchesLoading(false)
      setBranchesError(null)
      setSelectedBranch(null)
      return
    }
    let alive = true
    const repoId = confirmId
    const sizeKey = (branch: string) => `${repoId}@${branch}`
    setBranches(null)
    setBranchesLoading(true)
    setBranchesError(null)
    setSelectedBranch(null)
    setArch(null)
    const cachedArch = archCacheRef.current.get(repoId)
    if (cachedArch) {
      setArch(cachedArch)
    } else {
      void hfModelConfig(repoId, hfToken).then((config) => {
        if (!alive) return
        const info = architectureFromConfig(config)
        // Only cache successful reads: a gated/offline repo may work later with a token.
        if (config) archCacheRef.current.set(repoId, info)
        setArch(info)
      })
    }
    void (async () => {
      try {
        const refs = sortQuantBranches(await hfRefs(repoId))
        // Collection repos keep weights on quant sub-branches (main is empty); other repos
        // download main, with any extra branches as alternatives.
        const names = collectionOnly ? refs : ['main', ...refs]
        if (!alive) return
        const mainSize = sizesRef.current[repoId]
        if (!collectionOnly && mainSize !== undefined && mainSize !== null) branchSizesRef.current.set(sizeKey('main'), mainSize)
        setBranches(names.map((name) => ({ name, size: branchSizesRef.current.get(sizeKey(name)) })))
        if (!collectionOnly) setSelectedBranch('main')
        setBranchesLoading(false)
        const missing = names.filter((name) => !branchSizesRef.current.has(sizeKey(name)))
        for (let i = 0; i < missing.length; i += 6) {
          const batch = missing.slice(i, i + 6)
          await Promise.all(
            batch.map(async (name) => {
              try {
                branchSizesRef.current.set(sizeKey(name), repoSize(await hfTree(repoId, '', name)))
              } catch {
                branchSizesRef.current.set(sizeKey(name), null)
              }
            }),
          )
          if (!alive) return
          setBranches((prev) => prev?.map((b) => ({ ...b, size: branchSizesRef.current.get(sizeKey(b.name)) })) ?? prev)
        }
      } catch (e) {
        if (!alive) return
        setBranchesError(e instanceof Error ? e.message : String(e))
        setBranchesLoading(false)
      }
    })()
    return () => {
      alive = false
    }
  }, [confirmId, collectionOnly, hfToken])

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Add from Hugging Face</CardTitle>
          <CardDescription>
            ExLlamaV3 models on Hugging Face (search, sizes, and download counts via the Hugging Face API).
            Counts show downloads in the last 30 days and all-time. TabbyAPI saves downloads to the server&apos;s model folder (tabbyAPI/models).
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="password"
              className="min-w-56 flex-1"
              name="hf-token"
              aria-label="Hugging Face token"
              placeholder="Hugging Face token (optional, for gated models)"
              value={tokenInput}
              autoComplete="off"
              onChange={(e) => setTokenInput(e.target.value)}
            />
            <Button variant="outline" onClick={() => void saveToken()}>
              Save token
            </Button>
            <Button variant="ghost" onClick={removeToken}>
              Remove
            </Button>
          </div>
          {tokenError ? (
            <Alert variant="destructive">
              <AlertTitle>{tokenError}</AlertTitle>
            </Alert>
          ) : null}

          {specTiles.length > 0 ? (
            <>
              <Card>
                <CardContent className="flex flex-col gap-3 pt-4">
                  <p className="flex items-center gap-1.5 text-sm font-medium">
                    <Monitor aria-hidden="true" className="size-4" />
                    This computer
                  </p>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {specTiles.map((tile) => (
                      <div key={tile.label} className="flex items-start gap-2">
                        <tile.icon aria-hidden="true" className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                        <div className="min-w-0">
                          <p className="text-xs text-muted-foreground">{tile.label}</p>
                          <p className="truncate text-sm font-medium" title={tile.value}>
                            {tile.value}
                          </p>
                          {tile.sub ? <p className="text-xs text-muted-foreground">{tile.sub}</p> : null}
                        </div>
                      </div>
                    ))}
                  </div>
                </CardContent>
              </Card>
              {budgetSummary ? <p className="text-sm text-muted-foreground">{budgetSummary}</p> : null}
            </>
          ) : (
            <p className="text-sm text-muted-foreground">
              Run ./install.sh or ./start.sh on the server PC once to detect its hardware for recommendations.
            </p>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="min-w-56 flex-1"
              name="hf-search"
              aria-label="Search Hugging Face models"
              autoComplete="off"
              placeholder="Search huggingface models"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  setDebouncedQuery(query)
                  setNonce((n) => n + 1)
                }
              }}
            />
            <Select value={sort} onValueChange={(v) => setSort(v as HfSort)}>
              <SelectTrigger className="w-48">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="recommended">Recommended</SelectItem>
                <SelectItem value="downloads">Most downloaded</SelectItem>
                <SelectItem value="likes">Most liked</SelectItem>
                <SelectItem value="createdAt">Newest</SelectItem>
                <SelectItem value="lastModified">Recently updated</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Switch id="hf-collection-only" checked={collectionOnly} onCheckedChange={setCollectionOnly} />
            <Label htmlFor="hf-collection-only" className="text-sm font-normal">
              Turboderp EXL3 collection only
            </Label>
            <a
              href={EXL3_COLLECTION_URL}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              huggingface.co/collections/turboderp/exl3-models
            </a>
          </div>

          <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Model format">
            {([
              ['all', 'All'],
              ['exl3', 'EXL3'],
              ['fp16', 'FP16'],
              ['bf16', 'BF16'],
            ] as const).map(([value, label]) => (
              <Button
                key={value}
                type="button"
                size="sm"
                variant={precision === value ? 'default' : 'outline'}
                aria-pressed={precision === value}
                onClick={() => setPrecision(value)}
              >
                {label}
              </Button>
            ))}
            <span className="text-xs text-muted-foreground">EXL3 is the recommended format for ExLlamaV3; All hides EXL3 models, FP16/BF16 are unquantized.</span>
          </div>

          {searchError ? (
            <Alert variant="destructive">
              <AlertTitle>Search failed</AlertTitle>
              <AlertDescription className="whitespace-pre-wrap">{searchError}</AlertDescription>
            </Alert>
          ) : null}
          {downloadError ? (
            <Alert variant="destructive">
              <AlertTitle>Download failed</AlertTitle>
              <AlertDescription className="whitespace-pre-wrap">{downloadError}</AlertDescription>
            </Alert>
          ) : null}

          <div className="min-h-6">
            {slowBusy ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Spinner className="size-4" />
                {loading
                  ? loadingMore
                    ? 'Loading more models from Hugging Face…'
                    : 'Searching Hugging Face…'
                  : 'Loading model sizes from Hugging Face…'}
              </p>
            ) : null}
          </div>

          {loading && results.length === 0 ? (
            <div className="flex flex-col gap-2" aria-label="Loading models">
              {Array.from({ length: 5 }).map((_, i) => (
                <Skeleton key={i} className="h-10 w-full" />
              ))}
            </div>
          ) : results.length === 0 && !searchError ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>
                  {collectionOnly
                    ? debouncedQuery
                      ? 'No collection models match'
                      : 'No models in the Turboderp collection'
                    : `No ${precision === 'all' ? 'text-generation' : precision.toUpperCase()} models found`}
                </EmptyTitle>
                <EmptyDescription>
                  {collectionOnly ? 'Try a different search or turn off the collection filter.' : 'Try a different search.'}
                </EmptyDescription>
              </EmptyHeader>
            </Empty>
          ) : visibleResults.length > 0 ? (
            <Table className="table-fixed">
              <TableHeader>
                <TableRow>
                  <TableHead>Model</TableHead>
                  <TableHead className="w-28">Size</TableHead>
                  <TableHead className="w-56">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {pageRows.map((m) => {
                  const installed = isInstalled(m.id, installedIds)
                  const invalid = isInstalled(m.id, invalidIds)
                  const rel = relativeTime(m.lastModified)
                  const modelSize = collectionOnly ? undefined : sizes[m.id]
                  const fit = fitForModelBytes(modelSize, effectiveBudget)
                  const popularity = [
                    m.downloads !== null && m.downloads > 0 ? `↓ ${formatCount(m.downloads)} downloads (30 days)` : null,
                    m.downloadsAllTime !== null && m.downloadsAllTime > 0 ? `↓ ${formatCount(m.downloadsAllTime)} all-time` : null,
                    m.likes !== null && m.likes > 0 ? `♥ ${formatCount(m.likes)} likes` : null,
                  ].filter((x): x is string => x !== null)
                  const meta = [
                    ...popularity,
                    ...(rel ? [`updated ${rel}`] : []),
                    ...(m.license ? [m.license] : []),
                    ...(m.base_model ? [`base: ${m.base_model}`] : []),
                  ].join(' · ')
                  return (
                    <TableRow key={m.id}>
                      <TableCell className="whitespace-normal">
                        <div className="flex flex-wrap items-center gap-2">
                          <a href={'https://huggingface.co/' + m.id} target="_blank" rel="noreferrer" className="min-w-0 font-bold break-all hover:underline">
                            {m.id}
                          </a>
                          {m.pipeline_tag ? <Badge variant="secondary">{m.pipeline_tag}</Badge> : null}
                          {modelPrecisions(m)
                            .filter((p) => p !== 'exl3')
                            .map((p) => (
                              <Badge key={p} variant="outline">
                                {p.toUpperCase()}
                              </Badge>
                            ))}
                          {fit === 'fits' ? <Badge>Fits your GPU</Badge> : null}
                          {fit === 'offload' ? <Badge variant="secondary">CPU offload</Badge> : null}
                        </div>
                        <p className="min-h-4 text-xs break-all text-muted-foreground">{meta}</p>
                      </TableCell>
                      <TableCell className="w-28 tabular-nums">
                        {collectionOnly ? (
                          <span className="text-muted-foreground" title="Weights are on quant branches; choose one to see its size">
                            Per branch
                          </span>
                        ) : modelSize === undefined ? (
                          '…'
                        ) : modelSize === null ? (
                          '—'
                        ) : (
                          formatBytes(modelSize)
                        )}
                      </TableCell>
                      <TableCell className="w-56">
                        {hfBusy === m.id ? (
                          <div className="flex items-center gap-1">
                            <Button size="sm" disabled>
                              <Spinner /> {cancelling ? 'Cancelling…' : 'Downloading…'}
                            </Button>
                            <Button size="sm" variant="destructive" disabled={cancelling} onClick={() => void cancelDownload(m.id)}>
                              Cancel
                            </Button>
                          </div>
                        ) : invalid ? (
                          <Button
                            size="sm"
                            className="bg-orange-500 text-white hover:bg-orange-600"
                            disabled={!isAdmin || hfBusy !== null}
                            title={
                              !isAdmin
                                ? 'Admin key required'
                                : 'Incomplete download: delete the partial folder on the server PC, then retry'
                            }
                            onClick={() => setConfirmId(m.id)}
                          >
                            Retry
                          </Button>
                        ) : installed ? (
                          <Button
                            size="sm"
                            disabled
                            className="bg-green-600 text-white hover:bg-green-600 disabled:opacity-100"
                            title="Already installed"
                          >
                            Downloaded
                          </Button>
                        ) : (
                          <Button size="sm" disabled={!isAdmin || hfBusy !== null} title={!isAdmin ? 'Admin key required' : undefined} onClick={() => setConfirmId(m.id)}>
                            {collectionOnly ? 'Choose quant' : 'Download'}
                          </Button>
                        )}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          ) : sort === 'recommended' && effectiveBudget.totalUsableBytes !== null && results.length > 0 ? (
            <p className="text-sm text-muted-foreground">
              No models in this list fit your GPU + RAM yet (models still loading their size count as fitting).
              Try the next page, a different search, or a smaller quant.
            </p>
          ) : null}

          {results.length > 0 ? (
            <div className="flex flex-wrap items-center gap-1">
              <Button
                variant="outline"
                size="sm"
                disabled={effectivePage <= 1 || loading}
                onClick={() => setUiPage(effectivePage - 1)}
              >
                Prev
              </Button>
              {pageNumbers.map((n, i) =>
                n === '…' ? (
                  <span key={`gap-${i}`} className="px-1 text-muted-foreground">…</span>
                ) : (
                  <Button
                    key={n}
                    variant={n === effectivePage ? 'default' : 'outline'}
                    size="sm"
                    disabled={loadingMore}
                    onClick={() => setUiPage(n)}
                  >
                    {n}
                  </Button>
                ),
              )}
              <Button
                variant="outline"
                size="sm"
                disabled={loading || (effectivePage >= totalPages && lastPageCount < 50)}
                onClick={goNextPage}
              >
                {loadingMore ? (
                  <>
                    <Spinner /> Loading…
                  </>
                ) : (
                  'Next'
                )}
              </Button>
              <span className="ml-2 text-xs text-muted-foreground">
                Page {effectivePage} of {totalPages} · {visibleResults.length} models
                {!collectionOnly && sort === 'recommended' && effectiveBudget.totalUsableBytes !== null ? ' that fit' : ''}
              </span>
            </div>
          ) : null}

          {hfBusy ? (
            <Alert>
              <AlertDescription>Downloads run on the server and can take a long time. Keep this page open; use Cancel on the model row to stop and remove partial files.</AlertDescription>
            </Alert>
          ) : null}
        </CardContent>
      </Card>

      <AlertDialog open={confirmId !== null} onOpenChange={(open) => { if (!open) setConfirmId(null) }}>
        <AlertDialogContent className="data-[size=default]:sm:max-w-lg">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmInvalid
                ? `Retry ${confirmId}?`
                : collectionOnly
                  ? `Choose a quant branch for ${confirmId}`
                  : `Download ${confirmId}?`}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmInvalid
                ? collectionOnly
                  ? `This model has an incomplete download on the server. First delete tabbyAPI/models/${confirmId?.split('/').pop()} on the server PC (in Explorer, or with: cd <suite> && ./install.sh --delete-incomplete-model ${confirmId?.split('/').pop()}), then pick the quant branch to retry.`
                  : `This model has an incomplete download on the server. First delete tabbyAPI/models/${confirmId?.split('/').pop()} on the server PC (in Explorer, or with: cd <suite> && ./install.sh --delete-incomplete-model ${confirmId?.split('/').pop()}), then confirm to retry. The server refuses to download into an existing folder.`
                : collectionOnly
                  ? `The weights for this model live on quant sub-branches, not main. Pick a branch; TabbyAPI checks out that revision into tabbyAPI/models/${confirmId?.split('/').pop()}. Sizes and fit below are for each branch — delete any existing folder first, the server refuses folders that already exist.`
                  : "TabbyAPI downloads the model to the server's model folder. Pick a branch below (main is preselected); sizes and fit are shown per branch. This uses network and disk, and the server refuses folders that already exist. If a previous download was interrupted, delete the partial folder first (in Explorer, or with ./install.sh --delete-incomplete-model <folder> in the suite dir)."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="flex flex-col gap-2">
            {budgetSummary ? <p className="text-xs text-muted-foreground">{budgetSummary}</p> : null}
            {arch?.shape && arch.contextLength ? (
              <p className="text-xs text-muted-foreground">
                Context fit assumes FP16 KV cache, 1 sequence, and the model's {formatCount(arch.contextLength)}-token max context.
              </p>
            ) : null}
            {branchesError ? (
              <Alert variant="destructive">
                <AlertDescription className="whitespace-pre-wrap">Could not load branches: {branchesError}</AlertDescription>
              </Alert>
            ) : null}
            {branchesLoading ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground" role="status">
                <Spinner className="size-4" /> Loading branches…
              </p>
            ) : null}
            {branches && branches.length === 0 ? (
              <p className="text-sm text-muted-foreground">No branches found; main will be downloaded.</p>
            ) : null}
            {branches && branches.length > 0 ? (
              <RadioGroup
                value={selectedBranch ?? ''}
                onValueChange={setSelectedBranch}
                className="max-h-64 gap-1 overflow-y-auto pr-1"
                aria-label="Branch"
              >
                {branches.map((b) => {
                  const details = fitDetailsForBytes(b.size, effectiveBudget)
                  const shape = arch?.shape ?? null
                  const ctx = arch?.contextLength ?? null
                  const context =
                    b.size !== undefined && b.size !== null && shape && ctx !== null
                      ? contextFitForBytes({ weightsBytes: b.size, budget: effectiveBudget, shape, contextLength: ctx })
                      : null
                  return (
                    <Label
                      key={b.name}
                      htmlFor={`branch-${b.name}`}
                      className="flex cursor-pointer items-center gap-2 rounded-md border p-2 text-xs font-normal"
                    >
                      <RadioGroupItem value={b.name} id={`branch-${b.name}`} />
                      <span className="min-w-0 flex-1 font-mono break-all">{b.name}</span>
                      <span className="shrink-0 tabular-nums text-muted-foreground">
                        {b.size === undefined ? '…' : b.size === null ? '—' : formatBytes(b.size)}
                      </span>
                      {context ? (
                        context.fit === 'performance_optimal' ? (
                          <Badge className="shrink-0" title={`KV cache ${formatBytes(context.kvCacheBytes ?? 0)} at ${formatCount(ctx ?? 0)} tokens`}>Fits GPU</Badge>
                        ) : context.fit === 'context_fit' ? (
                          <Badge variant="secondary" className="shrink-0" title={`KV cache ${formatBytes(context.kvCacheBytes ?? 0)}`}>
                            CPU offload · ~{formatGiB(context.offloadBytes ?? 0)} GB
                          </Badge>
                        ) : context.fit === 'weights_fit' ? (
                          <Badge variant="outline" className="shrink-0" title="Weights fit, but the KV cache at the model's max context exceeds GPU + RAM">KV exceeds RAM</Badge>
                        ) : (
                          <Badge variant="outline" className="shrink-0">Too large</Badge>
                        )
                      ) : null}
                      {!context && b.size !== undefined && b.size !== null && details.fit === 'fits' ? <Badge className="shrink-0">Fits GPU</Badge> : null}
                      {!context && b.size !== undefined && b.size !== null && details.fit === 'offload' ? (
                        <Badge variant="secondary" className="shrink-0">CPU offload · ~{formatGiB(details.offloadBytes ?? 0)} GB to RAM</Badge>
                      ) : null}
                      {!context && b.size !== undefined && b.size !== null && details.fit === 'too-big' ? (
                        <Badge variant="outline" className="shrink-0">Too large by ~{formatGiB(details.overBytes ?? 0)} GB</Badge>
                      ) : null}
                    </Label>
                  )
                })}
              </RadioGroup>
            ) : null}
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={collectionOnly && (branchesLoading || branchesError !== null || branches === null || (branches.length > 0 && selectedBranch === null))}
              onClick={() => {
                const id = confirmId
                const revision = selectedBranch
                setConfirmId(null)
                if (id) void doDownload(id, revision)
              }}
            >
              {confirmInvalid ? 'Retry download' : selectedBranch !== null && selectedBranch !== 'main' ? 'Download branch' : 'Download'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
})

function LoadFieldControl({
  field,
  editKey,
  value,
  raw,
  error,
  description,
  onValue,
  onRaw,
  onClear,
}: {
  field: LoadOptionField
  editKey: string
  value: unknown
  raw?: string
  error?: string
  description: string
  onValue: (v: unknown | undefined) => void
  onRaw: (raw: string) => void
  onClear: () => void
}) {
  const isSet = value !== undefined
  const showClear = isSet || (raw !== undefined && raw !== '')
  const label = (
    <span className="flex flex-wrap items-center gap-1">
      {humanizeFieldLabel(field.name)}
      <span className="font-mono text-xs font-normal text-muted-foreground">{field.name}</span>
      {showClear ? (
        <Button type="button" variant="ghost" size="icon-xs" aria-label={`Clear ${field.name}`} title="Clear (backend default applies)" onClick={onClear}>
          <X aria-hidden="true" />
        </Button>
      ) : null}
    </span>
  )
  const fieldId = `load-${editKey.replace(/[^a-zA-Z0-9_-]/g, '-')}`
  const toggleRow = (options: string[], current: string | null, onPick: (v: string) => void) => (
    <div className="flex flex-wrap gap-1" role="group" aria-label={field.name}>
      {options.map((o) => (
        <Button
          key={o}
          type="button"
          size="sm"
          variant={current === o ? 'default' : 'outline'}
          aria-pressed={current === o}
          onClick={() => onPick(o)}
        >
          {o}
        </Button>
      ))}
    </div>
  )

  let control: React.ReactNode = null
  if (field.type === 'bool') {
    const defaultBool = boolDefaultValue(field.default)
    const boolCurrent = isSet
      ? value === true || value === 'true'
        ? 'true'
        : 'false'
      : defaultBool !== null
        ? String(defaultBool)
        : 'unset'
    control = (
      <RadioGroup
        value={boolCurrent}
        className="flex flex-wrap gap-4"
        onValueChange={(v) => (v === 'unset' ? onValue(undefined) : onValue(v === 'true'))}
      >
        {[
          ...(defaultBool !== null
            ? []
            : [{ value: 'unset', label: field.default == null || field.default === '' ? 'Unset' : `Unset · default ${String(field.default)}` }]),
          { value: 'true', label: 'True' },
          { value: 'false', label: 'False' },
        ].map((option) => (
          <Field key={option.value} orientation="horizontal">
            <RadioGroupItem value={option.value} id={`${fieldId}-${option.value}`} />
            <FieldLabel htmlFor={`${fieldId}-${option.value}`}>{option.label}</FieldLabel>
          </Field>
        ))}
      </RadioGroup>
    )
  } else if (field.type === 'int' || field.type === 'float') {
    control = (
      <Input
        id={fieldId}
        name={field.name}
        type="number"
        min={field.min ?? undefined}
        max={field.max ?? undefined}
        step={field.step ?? (field.type === 'int' ? 1 : 'any')}
        placeholder={`backend default: ${field.default ?? ''}`}
        value={isSet ? String(value) : numericText(field.default)}
        onChange={(e) => onValue(e.target.value === '' ? undefined : Number(e.target.value))}
      />
    )
  } else if (field.type === 'choice') {
    const choices = field.choices ?? []
    if (choices.length > 0 && choices.length <= 12) {
      const current = isSet ? String(value) : field.default != null && choices.includes(String(field.default)) ? String(field.default) : null
      control = (
        <div className="flex flex-col gap-1.5">
          {toggleRow(choices, current, (v) => onValue(v))}
          {field.free ? (
            <Input
              id={fieldId}
              name={field.name}
              placeholder={`Custom value, or backend default: ${field.default ?? ''}`}
              value={current !== null && !choices.includes(current) ? current : ''}
              onChange={(e) => onValue(e.target.value || undefined)}
            />
          ) : null}
        </div>
      )
    } else if (field.free) {
      control = (
        <Input id={fieldId} name={field.name} placeholder={`backend default: ${field.default ?? ''}`} value={isSet ? String(value) : scalarText(field.default)} onChange={(e) => onValue(e.target.value || undefined)} />
      )
    } else {
      const defaultInChoices = field.default != null && choices.includes(String(field.default))
      control = (
        <Select name={field.name} value={isSet ? String(value) : defaultInChoices ? String(field.default) : UNSET} onValueChange={(v) => onValue(v === UNSET ? undefined : v)}>
          <SelectTrigger id={fieldId} className="w-full">
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {defaultInChoices ? null : <SelectItem value={UNSET}>{field.default == null || field.default === '' ? 'Unset' : `Unset · default ${String(field.default)}`}</SelectItem>}
            {choices.map((c) => (
              <SelectItem key={c} value={c}>
                {c}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      )
    }
  } else if (field.type === 'list') {
    control = (
      <Textarea
        id={fieldId}
        name={field.name}
        rows={2}
        placeholder="comma-separated numbers"
        value={raw ?? (isSet ? (Array.isArray(value) ? value.map(String).join(', ') : String(value)) : Array.isArray(field.default) ? field.default.map(String).join(', ') : scalarText(field.default))}
        onChange={(e) => onRaw(e.target.value)}
      />
    )
  } else if (field.type === 'json') {
    control = (
      <Textarea id={fieldId} name={field.name} rows={3} className="font-mono" placeholder="JSON" value={raw ?? (isSet ? JSON.stringify(value) : field.default !== undefined ? JSON.stringify(field.default) : '')} onChange={(e) => onRaw(e.target.value)} />
    )
  } else if (field.type === 'number_or_auto') {
    control = (
      <Input
        id={fieldId}
        name={field.name}
        placeholder={`backend default: ${field.default ?? 'auto'}`}
        value={isSet ? String(value) : numericText(field.default)}
        onChange={(e) => {
          const v = e.target.value
          if (!v) onValue(undefined)
          else if (v === 'auto') onValue('auto')
          else {
            const n = Number(v)
            onValue(Number.isNaN(n) ? v : n)
          }
        }}
      />
    )
  } else {
    control = <Input id={fieldId} name={field.name} placeholder={`backend default: ${field.default ?? ''}`} value={isSet ? String(value) : scalarText(field.default)} onChange={(e) => onValue(e.target.value || undefined)} />
  }

  return (
    <Field>
      <FieldLabel htmlFor={fieldId}>{label}</FieldLabel>
      {control}
      {description ? <FieldDescription>{description}</FieldDescription> : null}
      {error ? <FieldError>{error}</FieldError> : null}
    </Field>
  )
}
