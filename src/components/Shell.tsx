import { useCallback, useEffect, useState } from 'react'
import { Link, Outlet } from 'react-router-dom'
import { toast } from 'sonner'
import { Check, Copy, Download, Eye, EyeOff, Info, LogOut, Monitor, Moon, Sun } from 'lucide-react'
import { apiJson, describeError, isUnauthorized } from '@/api/client'
import type { AuthPermissionResponse, HealthCheckResponse, ModelCard } from '@/api/types'
import { syncStartupModel } from '@/lib/startup'
import {
  applyTheme, clearSession, DEFAULT_BASE_URL, getThemeChoice, MODEL_CHANGED_EVENT, setTheme, settings, subscribeSettings, updateSettings,
} from '@/settings'
import type { ThemeChoice } from '@/settings'
import { AppCtx } from '@/appContext'
import AppSidebar from '@/components/AppSidebar'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog'
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Field, FieldDescription, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from '@/components/ui/input-group'
import { Switch } from '@/components/ui/switch'
import {
  SidebarInset, SidebarProvider, SidebarTrigger,
} from '@/components/ui/sidebar'

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>
}
import { Separator } from '@/components/ui/separator'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'

const THEME_ITEMS: { value: ThemeChoice; label: string; icon: typeof Monitor }[] = [
  { value: 'system', label: 'System', icon: Monitor },
  { value: 'light', label: 'Light', icon: Sun },
  { value: 'dark', label: 'Dark', icon: Moon },
]

interface NetworkAccessState {
  host: string
  port?: number
  tailscale_ip?: string | null
  restarting?: boolean
  requires_restart?: boolean
  rebind_pending?: boolean
}

export default function Shell() {
  const [permission, setPermission] = useState<string | null>(null)
  const [modelName, setModelName] = useState<string | null>(null)
  const [health, setHealth] = useState<HealthCheckResponse | null>(null)
  const [connError, setConnError] = useState<string | null>(null)
  const [showConn, setShowConn] = useState(false)
  const [draftBase, setDraftBase] = useState(settings.baseUrl)
  const [draftKey, setDraftKey] = useState(settings.apiKey)
  const [showKey, setShowKey] = useState(false)
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null)

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault()
      setInstallPrompt(e as BeforeInstallPromptEvent)
    }
    const onInstalled = () => setInstallPrompt(null)
    window.addEventListener('beforeinstallprompt', onPrompt)
    window.addEventListener('appinstalled', onInstalled)
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt)
      window.removeEventListener('appinstalled', onInstalled)
    }
  }, [])
  const [exposeRemote, setExposeRemote] = useState<boolean | null>(null)
  const [accessPort, setAccessPort] = useState(5000)
  const [accessBusy, setAccessBusy] = useState(false)
  const [themeChoice, setThemeChoice] = useState<ThemeChoice>(() => getThemeChoice())

  const refreshModel = useCallback(async () => {
    try {
      const m = await apiJson<ModelCard>('/v1/model')
      setModelName(m.id)
    } catch {
      setModelName(null)
    }
  }, [])

  const refresh = useCallback(async (): Promise<{ permission: string | null; error: string | null }> => {
    let perm: string | null = null
    let error: string | null = null
    try {
      const p = await apiJson<AuthPermissionResponse>('/v1/auth/permission')
      perm = p.permission
      setPermission(p.permission)
      setConnError(null)
    } catch (e) {
      perm = null
      error = isUnauthorized(e) ? 'Invalid/missing API key' : describeError(e)
      setPermission(null)
      setConnError(error)
    }
    try {
      setHealth(await apiJson<HealthCheckResponse>('/health'))
    } catch {
      setHealth(null)
    }
    void refreshModel()
    return { permission: perm, error }
  }, [refreshModel])

  useEffect(() => {
    applyTheme()
    void refresh()
    const unsub = subscribeSettings(() => setThemeChoice(getThemeChoice()))
    const onModel = () => void refreshModel()
    window.addEventListener(MODEL_CHANGED_EVENT, onModel)
    return () => {
      unsub()
      window.removeEventListener(MODEL_CHANGED_EVENT, onModel)
    }
  }, [refresh, refreshModel])

  // Existing stars predate the startup-model setting: seed config.yml's
  // model_name from the latest star when none is configured yet.
  useEffect(() => {
    if (permission !== 'admin') return
    void syncStartupModel().catch(() => {
      // Non-fatal: starring in the Models tab reports startup-model errors.
    })
  }, [permission])

  const openConn = () => {
    setDraftBase(settings.baseUrl)
    setDraftKey(settings.apiKey)
    setShowKey(false)
    setShowConn(true)
    setExposeRemote(null)
    void apiJson<NetworkAccessState>('/v1/network/access')
      .then((r) => {
        setExposeRemote(r.host === '0.0.0.0')
        if (r.port) setAccessPort(r.port)
      })
      .catch(() => setExposeRemote(null))
  }

  const setExpose = async (on: boolean) => {
    if (accessBusy) return
    const previous = exposeRemote
    const expectedHost = on ? '0.0.0.0' : '127.0.0.1'
    setAccessBusy(true)
    setExposeRemote(on)
    try {
      const r = await apiJson<NetworkAccessState>('/v1/network/access', {
        method: 'POST',
        body: { host: expectedHost },
      })
      if (r.restarting || r.rebind_pending) {
        const deadline = Date.now() + 20_000
        let applied = false
        while (Date.now() < deadline) {
          const pause = Promise.withResolvers<void>()
          setTimeout(pause.resolve, 250)
          await pause.promise
          try {
            const cur = await apiJson<NetworkAccessState>('/v1/network/access')
            if (!cur.rebind_pending && cur.host === expectedHost) {
              if (cur.port) setAccessPort(cur.port)
              applied = true
              break
            }
          } catch {
            // Expected while TabbyAPI is between listeners during the in-process rebind.
          }
        }
        if (!applied) throw new Error('TabbyAPI did not come back after rebinding.')
      } else if (r.requires_restart) {
        throw new Error('TabbyAPI could not restart automatically; restart it manually.')
      }
      if (on && r.tailscale_ip) {
        toast.success(`Exposure on — other devices can connect via http://${r.tailscale_ip}:${r.port ?? accessPort}`)
      } else {
        toast.success(on ? 'Exposure on — TabbyAPI rebound to 0.0.0.0' : 'Local-only — TabbyAPI rebound to 127.0.0.1')
      }
      void refresh()
    } catch (e) {
      setExposeRemote(previous ?? !on)
      toast.error(describeError(e))
    } finally {
      setAccessBusy(false)
    }
  }

  const saveConn = async () => {
    updateSettings({
      baseUrl: draftBase.trim().replace(/\/+$/, '') || DEFAULT_BASE_URL,
      apiKey: draftKey.trim(),
    })
    setShowConn(false)
    const r = await refresh()
    if (r.error) toast.error(r.error)
    else toast.success(`Connected · ${r.permission}`)
  }

  return (
    <AppCtx.Provider value={{ permission, isAdmin: permission === 'admin', modelName, health, connError, refresh, refreshModel }}>
      <TooltipProvider>
      <SidebarProvider>
        <AppSidebar />
        <SidebarInset className="h-dvh min-w-0">
          <header className="flex h-14 shrink-0 items-center gap-2 border-b px-4">
            <SidebarTrigger className="size-10 [&_svg]:size-5" />
            <Separator orientation="vertical" />
            <Badge asChild variant="outline" className="h-8 max-w-56 min-w-0 px-3 text-sm">
              <Link to="/status" className="truncate">{modelName ?? 'No model loaded'}</Link>
            </Badge>
            <div className="flex-1" />
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="size-10 [&_svg]:size-5" aria-label="Theme">
                  {themeChoice === 'dark' ? <Moon /> : themeChoice === 'light' ? <Sun /> : <Monitor />}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                {THEME_ITEMS.map((item) => (
                  <DropdownMenuItem key={item.value} onSelect={() => setTheme(item.value)}>
                    <item.icon />
                    <span className="flex-1">{item.label}</span>
                    {themeChoice === item.value ? <Check /> : null}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>
            {installPrompt ? (
              <Button
                variant="outline"
                size="lg"
                className="h-10 px-4 text-base"
                onClick={async () => {
                  await installPrompt.prompt()
                  const choice = await installPrompt.userChoice
                  if (choice.outcome === 'accepted') setInstallPrompt(null)
                }}
              >
                <Download data-icon="inline-start" />
                Install app
              </Button>
            ) : null}
            <Button variant="outline" size="lg" className="h-10 px-4 text-base" onClick={openConn}>
              Connection
            </Button>
            <Button variant="destructive" size="lg" className="h-10 px-4 text-base" onClick={() => clearSession()}>
              <LogOut data-icon="inline-start" />
              Sign out
            </Button>
          </header>

          <div id="main-content" tabIndex={-1} className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto p-4">
            {connError ? (
              <Alert variant="destructive">
                <AlertTitle>Cannot reach the server</AlertTitle>
                <AlertDescription>{connError}</AlertDescription>
              </Alert>
            ) : null}
            {health && health.status !== 'healthy' ? (
              <Alert>
                <AlertTitle>Backend unhealthy: {health.status}</AlertTitle>
                <AlertDescription className="whitespace-pre-wrap">
                  {health.issues.map((i) => JSON.stringify(i)).join('; ')}
                </AlertDescription>
              </Alert>
            ) : null}
            <Outlet />
          </div>
        </SidebarInset>
      </SidebarProvider>
      </TooltipProvider>

      <Dialog open={showConn} onOpenChange={setShowConn}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Connection</DialogTitle>
            <DialogDescription>Base URL and API key for this browser.</DialogDescription>
          </DialogHeader>
          <FieldGroup>
            <Field>
              <FieldLabel htmlFor="conn-base">Base URL</FieldLabel>
              <Input id="conn-base" value={draftBase} onChange={(e) => setDraftBase(e.target.value)} placeholder={DEFAULT_BASE_URL} />
              <FieldDescription>
                Server root — the dashboard appends API paths itself. For OpenAI-compatible tools (omp, SillyTavern) use the same host
                with <code>/v1</code> appended, e.g. <code>http://127.0.0.1:5000/v1</code>.
              </FieldDescription>
            </Field>
            <Field>
              <FieldLabel htmlFor="conn-key">Admin API key</FieldLabel>
              <InputGroup>
                <InputGroupInput
                  id="conn-key"
                  type={showKey ? 'text' : 'password'}
                  value={draftKey}
                  onChange={(e) => setDraftKey(e.target.value)}
                  placeholder="admin or api key"
                  autoComplete="off"
                />
                <InputGroupAddon align="inline-end">
                  <InputGroupButton
                    type="button"
                    size="icon-xs"
                    aria-label={showKey ? 'Hide Admin API key' : 'Show Admin API key'}
                    aria-pressed={showKey}
                    onClick={() => setShowKey((v) => !v)}
                  >
                    {showKey ? <EyeOff /> : <Eye />}
                  </InputGroupButton>
                  <InputGroupButton
                    type="button"
                    size="icon-xs"
                    aria-label="Copy Admin API key"
                    disabled={!draftKey}
                    onClick={() => {
                      void navigator.clipboard
                        .writeText(draftKey)
                        .then(() => toast.success('Copied Admin API key'))
                        .catch(() => toast.error('Copy failed'))
                    }}
                  >
                    <Copy />
                  </InputGroupButton>
                </InputGroupAddon>
              </InputGroup>
              <FieldDescription>
                An <code>api_key</code> is enough for chat/completions; an <code>admin_key</code> also allows loading models, generating
                keys, and network settings. Saved key permission: <strong>{permission ?? 'unknown'}</strong>.
              </FieldDescription>
              <p className="flex items-center gap-1 text-sm text-muted-foreground">
                <Info className="size-4 shrink-0" />
                <Link to="/admin/tokens" className="underline underline-offset-4 hover:text-foreground" onClick={() => setShowConn(false)}>
                  looking for a model api key?
                </Link>
              </p>
            </Field>
            <Field>
              <div className="flex items-center gap-2">
                <Switch
                  id="conn-expose"
                  checked={exposeRemote === true}
                  disabled={exposeRemote === null || accessBusy}
                  onCheckedChange={(v) => void setExpose(v)}
                />
                <FieldLabel htmlFor="conn-expose">Expose outside this machine (0.0.0.0)</FieldLabel>
              </div>
              <FieldDescription>
                Binds TabbyAPI to all network adapters so devices on your LAN/Tailscale can connect. Applies automatically by
                rebinding the backend (the loaded model stays in memory); an admin key is
                required{exposeRemote === null ? ' (could not read current setting)' : ''}.
              </FieldDescription>
            </Field>
          </FieldGroup>
          <DialogFooter>
            <Button variant="outline" onClick={() => setShowConn(false)}>
              Cancel
            </Button>
            <Button onClick={() => void saveConn()}>Save</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Toaster richColors position="bottom-right" />
    </AppCtx.Provider>
  )
}
