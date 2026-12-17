import { useCallback, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { toast } from 'sonner'
import { MoreHorizontal, PanelLeft, Plus, SlidersHorizontal } from 'lucide-react'
import { api, describeError, sseData } from '@/api/client'
import type { ChatStreamChunk } from '@/api/types'
import { useApp } from '@/appContext'
import OverridePresetCard from '@/components/OverridePresetCard'
import SamplerPanel from '@/components/SamplerPanel'
import type { SamplerOverrideEntry, SamplerValues } from '@/sampler'
import { samplerParams } from '@/sampler'
import ChatComposer from '@/components/chat/ChatComposer'
import type { PendingImage } from '@/components/chat/ChatComposer'
import ChatThread from '@/components/chat/ChatThread'
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Empty, EmptyContent, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import {
  Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle,
} from '@/components/ui/sheet'
import { applyAssistantAcc, buildChatMessages, emptyChatAcc, overlayStream, reduceChatChunk } from '@/lib/chatStream'
import type { ChatAcc } from '@/lib/chatStream'
import { CHAT_CURRENT_KEY, loadSessions, newSession, saveSessions } from '@/lib/chatStore'
import type { ChatSession } from '@/lib/chatStore'
import { deleteImage, getImage, putImage } from '@/lib/imageStore'
import { settings, updateSettings } from '@/settings'

const IMG_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/bmp']
const MAX_IMG = 20 * 1024 * 1024
const MAX_PIXELS = 50_000_000
const SIDEBAR_KEY = 'exllamawebui.chat.sidebar'
// Streaming: paint at most every 50ms; snapshot to localStorage every 800ms for reload recovery.
const STREAM_UI_MS = 50
const STREAM_SAVE_MS = 800
const PERSIST_DEBOUNCE_MS = 800

function readDataUrl(file: File): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>()
  const r = new FileReader()
  r.onload = () => resolve(String(r.result))
  r.onerror = () => reject(r.error)
  r.readAsDataURL(file)
  return promise
}

function imagePixels(dataUrl: string): Promise<number> {
  const { promise, resolve } = Promise.withResolvers<number>()
  const img = new Image()
  img.onload = () => resolve(img.naturalWidth * img.naturalHeight)
  img.onerror = () => resolve(0)
  img.src = dataUrl
  return promise
}

export default function ChatPage() {
  const { modelName } = useApp()
  const [sessions, setSessions] = useState<ChatSession[]>([])
  const [loaded, setLoaded] = useState(false)
  const [currentId, setCurrentId] = useState<string>(() => {
    try {
      return localStorage.getItem(CHAT_CURRENT_KEY) ?? ''
    } catch {
      return ''
    }
  })
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState<PendingImage[]>([])
  const [values, setValues] = useState<SamplerValues>({})
  const [overrides, setOverrides] = useState<Record<string, SamplerOverrideEntry> | null>(null)
  const [busy, setBusy] = useState(false)
  const [markdown, setMarkdown] = useState(settings.markdown)
  const [renamingId, setRenamingId] = useState<string | null>(null)
  const [renameDraft, setRenameDraft] = useState('')
  const [deletingId, setDeletingId] = useState<string | null>(null)
  const [showSessions, setShowSessions] = useState<boolean>(() => {
    try {
      return localStorage.getItem(SIDEBAR_KEY) !== 'closed'
    } catch {
      return true
    }
  })
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [streamView, setStreamView] = useState<{ sessionId: string; content: string; reasoning: string } | null>(null)
  const abortRef = useRef<AbortController | null>(null)
  const persistNotified = useRef(false)
  const sessionsRef = useRef<ChatSession[]>([])
  const loadedRef = useRef(false)
  const currentIdRef = useRef(currentId)
  const streamRef = useRef<{ sessionId: string; acc: ChatAcc } | null>(null)
  const uiTimerRef = useRef<number | null>(null)
  const saveTimerRef = useRef<number | null>(null)
  const persistTimerRef = useRef<number | null>(null)

  const current = sessions.find((s) => s.id === currentId) ?? sessions[0] ?? null

  useEffect(() => {
    let cancelled = false
    void loadSessions()
      .then((loadedSessions) => {
        if (cancelled) return
        setSessions(loadedSessions)
        setLoaded(true)
      })
      .catch(() => {
        if (!cancelled) setLoaded(true)
      })
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    sessionsRef.current = sessions
  }, [sessions])

  useEffect(() => {
    currentIdRef.current = current?.id ?? ''
  }, [current?.id])

  useEffect(() => {
    loadedRef.current = loaded
  }, [loaded])

  // Reads the latest sessions from the ref: usable after unmount and from stream timers.
  const persistSessions = useCallback((list: ChatSession[]) => {
    try {
      saveSessions(list)
      const id = currentIdRef.current || list[0]?.id
      if (id) localStorage.setItem(CHAT_CURRENT_KEY, id)
    } catch {
      if (!persistNotified.current) {
        persistNotified.current = true
        toast.error("Chats can't be saved in this browser")
      }
    }
  }, [])

  const persistNow = useCallback(() => {
    if (persistTimerRef.current !== null) {
      window.clearTimeout(persistTimerRef.current)
      persistTimerRef.current = null
    }
    persistSessions(sessionsRef.current)
  }, [persistSessions])

  // Debounced persistence: session edits write at most once per PERSIST_DEBOUNCE_MS.
  const schedulePersist = useCallback(() => {
    if (persistTimerRef.current !== null) return
    persistTimerRef.current = window.setTimeout(() => {
      persistTimerRef.current = null
      persistSessions(sessionsRef.current)
    }, PERSIST_DEBOUNCE_MS)
  }, [persistSessions])

  useEffect(() => {
    if (!loaded) return
    schedulePersist()
  }, [sessions, current?.id, loaded, schedulePersist])

  // Leaving the page mid-stream: keep what was received and stop the generation.
  useEffect(
    () => () => {
      if (loadedRef.current) persistNow()
      abortRef.current?.abort()
    },
    [persistNow],
  )

  // Throttled paint + slower recovery snapshot; both target the session captured at send time.
  const publishStream = useCallback(() => {
    if (uiTimerRef.current === null) {
      uiTimerRef.current = window.setTimeout(() => {
        uiTimerRef.current = null
        const s = streamRef.current
        if (s) setStreamView({ sessionId: s.sessionId, content: s.acc.content, reasoning: s.acc.reasoning })
      }, STREAM_UI_MS)
    }
    if (saveTimerRef.current === null) {
      saveTimerRef.current = window.setTimeout(() => {
        saveTimerRef.current = null
        const s = streamRef.current
        // Recovery snapshot only: React state stays untouched while tokens arrive.
        if (s) persistSessions(applyAssistantAcc(sessionsRef.current, s.sessionId, s.acc))
      }, STREAM_SAVE_MS)
    }
  }, [persistSessions])

  const flushStream = useCallback(() => {
    if (uiTimerRef.current !== null) {
      window.clearTimeout(uiTimerRef.current)
      uiTimerRef.current = null
    }
    if (saveTimerRef.current !== null) {
      window.clearTimeout(saveTimerRef.current)
      saveTimerRef.current = null
    }
  }, [])

  const toggleSessions = () => {
    setShowSessions((v) => {
      const next = !v
      try {
        localStorage.setItem(SIDEBAR_KEY, next ? 'open' : 'closed')
      } catch {
        // storage unavailable
      }
      return next
    })
  }

  const patchCurrent = useCallback(
    (patch: Partial<ChatSession>) => {
      if (!current) return
      const id = current.id
      setSessions((ss) => ss.map((s) => (s.id === id ? { ...s, ...patch, updatedAt: Date.now() } : s)))
    },
    [current],
  )

  const createChat = () => {
    const s = newSession()
    setSessions((ss) => [s, ...ss])
    setCurrentId(s.id)
    setDraft('')
    setPending([])
    setRenamingId(null)
  }

  const selectSession = (id: string) => {
    setCurrentId(id)
    setDraft('')
    setPending([])
    setRenamingId(null)
  }

  const commitRename = (id: string) => {
    const title = renameDraft.trim()
    if (title) setSessions((ss) => ss.map((s) => (s.id === id ? { ...s, title, updatedAt: Date.now() } : s)))
    setRenamingId(null)
  }

  const confirmDelete = () => {
    if (!deletingId) return
    const id = deletingId
    setSessions((ss) => ss.filter((s) => s.id !== id))
    if (currentId === id) {
      setCurrentId('')
      setDraft('')
      setPending([])
    }
    setDeletingId(null)
    setRenamingId(null)
  }

  const addFiles = async (files: FileList | File[]) => {
    for (const f of Array.from(files)) {
      if (!IMG_TYPES.includes(f.type)) {
        toast.error(`Rejected ${f.name}: only PNG/JPEG/WebP/GIF/BMP`)
        continue
      }
      if (f.size > MAX_IMG) {
        toast.error(`Rejected ${f.name}: over 20 MB`)
        continue
      }
      let dataUrl: string
      try {
        dataUrl = await readDataUrl(f)
      } catch {
        toast.error(`Rejected ${f.name}: could not be read`)
        continue
      }
      const pixels = await imagePixels(dataUrl)
      if (pixels > MAX_PIXELS) {
        toast.error(`Rejected ${f.name}: over 50 megapixels`)
        continue
      }
      const id = crypto.randomUUID()
      try {
        await putImage(id, dataUrl)
      } catch {
        toast.error("Chats can't be saved in this browser")
        continue
      }
      setPending((v) => [...v, { id, name: f.name, type: f.type, size: f.size }])
    }
  }

  const removePending = (id: string) => {
    setPending((v) => v.filter((p) => p.id !== id))
    void deleteImage(id).catch(() => {})
  }

  const send = async () => {
    if (!current || busy || (!draft.trim() && pending.length === 0)) return
    const sessionId = current.id
    const draftSnapshot = draft
    const pendingSnapshot = [...pending]
    const userMsg = {
      role: 'user' as const,
      content: draftSnapshot,
      ...(pendingSnapshot.length ? { imageIds: pendingSnapshot.map((p) => p.id) } : {}),
    }
    const history = [...current.messages, userMsg]
    const isFirstUser = current.messages.length === 0
    setSessions((ss) =>
      ss.map((s) =>
        s.id === sessionId
          ? {
              ...s,
              title: isFirstUser && draftSnapshot.trim() ? draftSnapshot.trim().slice(0, 60) : s.title,
              updatedAt: Date.now(),
              messages: [...history, { role: 'assistant', content: '', reasoning: '' }],
            }
          : s,
      ),
    )
    setDraft('')
    setPending([])

    const imageUrlById: Record<string, string> = {}
    const allIds = new Set<string>(pendingSnapshot.map((p) => p.id))
    for (const m of history) for (const id of m.imageIds ?? []) allIds.add(id)
    await Promise.all(
      [...allIds].map(async (id) => {
        try {
          const url = await getImage(id)
          if (url) imageUrlById[id] = url
        } catch {
          // missing image: skipped in message parts
        }
      }),
    )
    const messages = buildChatMessages(
      current,
      {
        content: draftSnapshot,
        imageIds: pendingSnapshot.map((p) => p.id),
        imageUrls: pendingSnapshot.map((p) => imageUrlById[p.id]).filter((u): u is string => Boolean(u)),
      },
      (id) => imageUrlById[id],
    )

    setBusy(true)
    const ctrl = new AbortController()
    abortRef.current = ctrl
    let acc = emptyChatAcc()
    streamRef.current = { sessionId, acc }
    setStreamView({ sessionId, content: '', reasoning: '' })
    let persistAcc: ChatAcc | null = acc
    try {
      const body: Record<string, unknown> = {
        messages,
        stream: true,
        stream_options: { include_usage: true },
        ...samplerParams(values),
      }
      const res = await api('/v1/chat/completions', { method: 'POST', body, signal: ctrl.signal })
      for await (const data of sseData(res)) {
        if (data === '[DONE]') break
        let chunk: ChatStreamChunk
        try {
          chunk = JSON.parse(data) as ChatStreamChunk
        } catch {
          continue
        }
        acc = reduceChatChunk(acc, chunk)
        streamRef.current = { sessionId, acc }
        publishStream()
      }
    } catch (e) {
      if (ctrl.signal.aborted) {
        persistAcc = { ...acc, finishReason: 'abort' }
      } else {
        toast.error(describeError(e))
        if (!acc.content && !acc.reasoning) {
          persistAcc = null
          const rolledBack = sessionsRef.current.map((s) =>
            s.id === sessionId ? { ...s, messages: s.messages.filter((_, i) => i !== s.messages.length - 1) } : s,
          )
          sessionsRef.current = rolledBack
          setSessions(rolledBack)
          setDraft(draftSnapshot)
          setPending(pendingSnapshot)
        } else {
          persistAcc = { ...acc, finishReason: acc.finishReason ?? 'error' }
        }
      }
    } finally {
      flushStream()
      streamRef.current = null
      setStreamView(null)
      // Flush the final accumulated response before persisting it.
      if (persistAcc) {
        const final = applyAssistantAcc(sessionsRef.current, sessionId, persistAcc)
        sessionsRef.current = final
        setSessions(final)
      }
      persistNow()
      setBusy(false)
      abortRef.current = null
    }
  }

  const deletingSession = deletingId ? sessions.find((s) => s.id === deletingId) : null

  return (
    <div className="flex min-h-0 flex-1 items-start gap-4">
      {showSessions ? (
        <aside className="flex max-h-full w-64 shrink-0 flex-col gap-2 overflow-y-auto pr-1">
          <Button onClick={createChat}>
            <Plus /> New chat
          </Button>
          {sessions.map((s) => (
            <div key={s.id} className="flex items-center gap-1">
              {renamingId === s.id ? (
                <Input
                  autoFocus
                  value={renameDraft}
                  onChange={(e) => setRenameDraft(e.target.value)}
                  onBlur={() => commitRename(s.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') commitRename(s.id)
                  }}
                />
              ) : (
                <>
                  <Button
                    variant={current?.id === s.id ? 'secondary' : 'ghost'}
                    className="h-auto flex-1 justify-start py-2 text-left whitespace-normal"
                    onClick={() => selectSession(s.id)}
                  >
                    {s.title || 'Untitled'}
                  </Button>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Session actions for ${s.title}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem
                        onSelect={() => {
                          setRenamingId(s.id)
                          setRenameDraft(s.title)
                        }}
                      >
                        Rename
                      </DropdownMenuItem>
                      <DropdownMenuItem variant="destructive" onSelect={() => setDeletingId(s.id)}>
                        Delete
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </>
              )}
            </div>
          ))}
        </aside>
      ) : null}

      <section className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-3">
        <div className="flex items-center gap-2">
          <Button variant="outline" size="icon-sm" aria-label="Toggle sessions" onClick={toggleSessions}>
            <PanelLeft />
          </Button>
          <div className="flex-1" />
          <Button
            variant="outline"
            size="sm"
            disabled={!current}
            onClick={() => setSettingsOpen(true)}
          >
            <SlidersHorizontal data-icon="inline-start" />
            Settings
          </Button>
        </div>
        {!loaded ? null : !current ? (
          <Empty>
            <EmptyHeader>
              <EmptyTitle>No chats yet</EmptyTitle>
            </EmptyHeader>
            <EmptyContent>
              <Button onClick={createChat}>New chat</Button>
            </EmptyContent>
          </Empty>
        ) : (
          <>
            <div className="flex min-h-0 flex-1 flex-col">
              <ChatThread
                messages={overlayStream(current.messages, streamView?.sessionId === current.id ? streamView : null)}
                markdown={markdown}
                busy={busy && streamView?.sessionId === current.id}
              />
            </div>
            {!modelName ? (
              <Alert>
                <AlertTitle>No model loaded</AlertTitle>
                <AlertDescription className="flex flex-wrap items-center gap-2">
                  <span>No model loaded — open Status to load one.</span>
                  <Button variant="outline" size="sm" asChild>
                    <Link to="/status?tab=models">Open Status</Link>
                  </Button>
                </AlertDescription>
              </Alert>
            ) : null}
            <ChatComposer
              draft={draft}
              onDraftChange={setDraft}
              pending={pending}
              onAddFiles={(files) => void addFiles(files)}
              onRemovePending={removePending}
              onSend={() => void send()}
              onStop={() => abortRef.current?.abort()}
              busy={busy}
              markdown={markdown}
              onMarkdownChange={(v) => {
                setMarkdown(v)
                updateSettings({ markdown: v })
              }}
              sendDisabled={!modelName}
            />
          </>
        )}
      </section>

      <Sheet open={settingsOpen} onOpenChange={setSettingsOpen}>
        <SheetContent side="right" className="sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Chat settings</SheetTitle>
            <SheetDescription>System prompt, sampler and override presets for this chat.</SheetDescription>
          </SheetHeader>
          {current ? (
            <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto px-4 pb-4">
              <FieldGroup>
                <Field>
                  <FieldLabel htmlFor="chat-system-prompt">System prompt</FieldLabel>
                  <Input
                    id="chat-system-prompt"
                    value={current.systemPrompt}
                    onChange={(e) => patchCurrent({ systemPrompt: e.target.value })}
                    placeholder="(optional)"
                  />
                </Field>
              </FieldGroup>
              <SamplerPanel mode="chat" values={values} onChange={setValues} overrides={overrides} />
              <OverridePresetCard overrides={overrides} onOverridesChange={setOverrides} />
            </div>
          ) : null}
        </SheetContent>
      </Sheet>

      <AlertDialog open={deletingId !== null} onOpenChange={(open) => !open && setDeletingId(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Delete this chat?</AlertDialogTitle>
            <AlertDialogDescription>
              Delete “{deletingSession?.title ?? 'Untitled'}”? This cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={confirmDelete}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
