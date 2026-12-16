import { useEffect, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { toast } from 'sonner'
import { Eye, EyeOff } from 'lucide-react'
import { Spinner } from '@/components/ui/spinner'
import { ApiError, apiJson, describeError } from '@/api/client'
import type { AuthPermissionResponse } from '@/api/types'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
import { Field, FieldGroup, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { DEFAULT_BASE_URL, isAuthenticated, saveSession, settings, subscribeSettings, updateSettings } from '@/settings'

export default function LoginPage() {
  const navigate = useNavigate()
  const location = useLocation()
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl)
  const [apiKey, setApiKey] = useState('')
  const [remember, setRemember] = useState(false)
  const [showKey, setShowKey] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errorTitle, setErrorTitle] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const from = (location.state as { from?: string } | null)?.from

  // Already signed in (e.g. a legacy builtin-UI key, or another tab signed
  // in): don't sit on the form, go to the destination.
  useEffect(() => {
    const check = () => {
      if (isAuthenticated()) navigate(from ?? '/', { replace: true })
    }
    check()
    return subscribeSettings(check)
  }, [navigate, from])

  const submit = async (e: React.FormEvent) => {
    e.preventDefault()
    const trimmedBase = baseUrl.trim().replace(/\/+$/, '') || DEFAULT_BASE_URL
    const trimmedKey = apiKey.trim()
    if (!trimmedKey || submitting) return
    setErrorTitle(null)
    setError(null)
    setSubmitting(true)
    const previousKey = settings.apiKey
    updateSettings({ baseUrl: trimmedBase })
    // api() sends settings.apiKey; set it (in memory only) for the probe so a
    // failed sign-in does not persist the wrong key as a legacy login.
    settings.apiKey = trimmedKey
    try {
      const res = await apiJson<AuthPermissionResponse>('/v1/auth/permission')
      saveSession(trimmedKey, res.permission === 'admin' || res.permission === 'api' ? res.permission : null, remember)
      toast.success('Signed in (' + res.permission + ')')
      const from = (location.state as { from?: string } | null)?.from
      navigate(from ?? '/', { replace: true })
    } catch (err) {
      settings.apiKey = previousKey
      if (err instanceof ApiError && err.status === 401) {
        setErrorTitle('Invalid API key')
        setError(err.message)
      } else if (err instanceof ApiError) {
        setErrorTitle('Sign in failed')
        setError(describeError(err))
      } else if (err instanceof TypeError) {
        setErrorTitle(`Cannot reach ${trimmedBase}. Is TabbyAPI running?`)
        setError(describeError(err))
      } else {
        setErrorTitle('Sign in failed')
        setError(describeError(err))
      }
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="mx-auto mt-16 w-full max-w-sm px-4">
      <Card>
        <CardHeader>
          <CardTitle>Sign in to ExllamaWebui</CardTitle>
          <CardDescription>Connect to your TabbyAPI server.</CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-4">
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor="login-base">Server URL</FieldLabel>
                <Input id="login-base" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={DEFAULT_BASE_URL} />
              </Field>
              <Field>
                <FieldLabel htmlFor="login-key">API key</FieldLabel>
                <div className="flex items-center gap-1">
                  <Input
                    id="login-key"
                    type={showKey ? 'text' : 'password'}
                    value={apiKey}
                    onChange={(e) => setApiKey(e.target.value)}
                    autoFocus
                    autoComplete="off"
                    className="flex-1"
                  />
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={showKey ? 'Hide API key' : 'Show API key'}
                    onClick={() => setShowKey((v) => !v)}
                  >
                    {showKey ? <EyeOff /> : <Eye />}
                  </Button>
                </div>
              </Field>
            </FieldGroup>
            <div className="flex items-center gap-2">
              <Checkbox id="login-remember" checked={remember} onCheckedChange={(v) => setRemember(v === true)} />
              <Label htmlFor="login-remember">Keep me signed in for 30 days</Label>
            </div>
            {errorTitle ? (
              <Alert variant="destructive">
                <AlertTitle>{errorTitle}</AlertTitle>
                {error ? <AlertDescription className="whitespace-pre-wrap">{error}</AlertDescription> : null}
              </Alert>
            ) : null}
            <Button type="submit" disabled={submitting || !apiKey.trim()}>
              {submitting ? (
                <>
                  <Spinner /> Signing in…
                </>
              ) : (
                'Sign in'
              )}
            </Button>
          </form>
          <Alert>
            <AlertTitle>You&apos;ll need an API key</AlertTitle>
            <AlertDescription>
              TabbyAPI requires an API key for every request. Your keys are in <code>api_tokens.yml</code> in the TabbyAPI folder: the admin key also unlocks model loading and downloads; an api key is enough for chat. The server prints both keys in its terminal when it starts.
            </AlertDescription>
          </Alert>
        </CardContent>
      </Card>
    </div>
  )
}
