import { useState } from 'react'
import { toast } from 'sonner'
import { Copy, KeyRound } from 'lucide-react'
import { apiJson, describeError } from '@/api/client'
import type { TokenEncodeResponse } from '@/api/types'
import { useAdminGate } from '@/appContext'
import PageHeader from '@/components/PageHeader'
import ToggleField from '@/components/ToggleField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { settings } from '@/settings'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'

interface Toggles {
  add_bos_token: boolean
  encode_special_tokens: boolean
  decode_special_tokens: boolean
}

function ToggleGroup({ idPrefix, value, onChange }: { idPrefix: string; value: Toggles; onChange: (v: Toggles) => void }) {
  return (
    <div className="flex flex-wrap gap-4">
      <ToggleField id={`${idPrefix}-bos`} label="add_bos_token" checked={value.add_bos_token} onCheckedChange={(v) => onChange({ ...value, add_bos_token: v })} />
      <ToggleField id={`${idPrefix}-enc`} label="encode_special_tokens" checked={value.encode_special_tokens} onCheckedChange={(v) => onChange({ ...value, encode_special_tokens: v })} />
      <ToggleField id={`${idPrefix}-dec`} label="decode_special_tokens" checked={value.decode_special_tokens} onCheckedChange={(v) => onChange({ ...value, decode_special_tokens: v })} />
    </div>
  )
}

const ALL_ON: Toggles = { add_bos_token: true, encode_special_tokens: true, decode_special_tokens: true }

export default function TokensPage() {
  const { gate } = useAdminGate()
  const [generatedKey, setGeneratedKey] = useState<string | null>(null)
  const [genBusy, setGenBusy] = useState(false)
  const [genError, setGenError] = useState<string | null>(null)
  const [encText, setEncText] = useState('')
  const [encMessages, setEncMessages] = useState('')
  const [encVars, setEncVars] = useState('')
  const [encError, setEncError] = useState<string | null>(null)
  const [encToggles, setEncToggles] = useState<Toggles>(ALL_ON)
  const [encOut, setEncOut] = useState<TokenEncodeResponse | null>(null)
  const [decIds, setDecIds] = useState('')
  const [decError, setDecError] = useState<string | null>(null)
  const [decToggles, setDecToggles] = useState<Toggles>(ALL_ON)
  const [decOut, setDecOut] = useState('')

  const encode = async (mode: 'text' | 'chat') => {
    setEncError(null)
    const body: Record<string, unknown> = { ...encToggles }
    if (mode === 'text') {
      body.text = encText
    } else {
      let messages: unknown
      try {
        messages = JSON.parse(encMessages) as unknown
      } catch (e) {
        setEncError(`Invalid messages JSON: ${e instanceof Error ? e.message : String(e)}`)
        return
      }
      if (!Array.isArray(messages)) {
        setEncError('Messages must be a JSON array')
        return
      }
      body.messages = messages
      if (encVars.trim()) {
        try {
          body.template_vars = JSON.parse(encVars) as unknown
        } catch (e) {
          setEncError(`Invalid template vars JSON: ${e instanceof Error ? e.message : String(e)}`)
          return
        }
      }
    }
    try {
      setEncOut(await apiJson<TokenEncodeResponse>('/v1/token/encode', { method: 'POST', body }))
    } catch (e) {
      const msg = describeError(e)
      setEncError(msg)
      toast.error(msg)
    }
  }

  const generateKey = async () => {
    setGenBusy(true)
    setGenError(null)
    try {
      const r = await apiJson<{ api_key: string }>('/v1/auth/api-keys', { method: 'POST', body: {} })
      setGeneratedKey(r.api_key)
    } catch (e) {
      const msg = describeError(e)
      setGenError(msg)
      toast.error(msg)
    } finally {
      setGenBusy(false)
    }
  }

  const copyKey = async () => {
    if (!generatedKey) return
    try {
      await navigator.clipboard.writeText(generatedKey)
      toast.success('Copied API key')
    } catch {
      toast.error('Copy failed')
    }
  }

  const decode = async () => {
    setDecError(null)
    const parts = decIds.split(/[\s,]+/).filter(Boolean)
    const ids = parts.map(Number)
    if (parts.length === 0 || ids.some((n) => !Number.isInteger(n))) {
      setDecError('Enter comma/space-separated integer token ids')
      return
    }
    try {
      const r = await apiJson<{ text: string }>('/v1/token/decode', { method: 'POST', body: { tokens: ids, ...decToggles } })
      setDecOut(r.text)
    } catch (e) {
      const msg = describeError(e)
      setDecError(msg)
      toast.error(msg)
    }
  }

  return (
    <div>
      <PageHeader title="Tokens" description="Generate API keys, encode text or chat messages, decode token ids." />
      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>API keys</CardTitle>
            <CardDescription>
              Generate a new API key for OpenAI-compatible clients. It is stored in <code>api_tokens.yml</code> on the server and shown only once — existing keys are never displayed.
            </CardDescription>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div>
              <Button {...gate} disabled={gate.disabled || genBusy} onClick={() => void generateKey()}>
                <KeyRound data-icon="inline-start" />
                {genBusy ? 'Generating…' : 'Generate API key'}
              </Button>
            </div>
            {genError ? <FieldError>{genError}</FieldError> : null}
            {generatedKey ? (
              <Alert>
                <AlertTitle>New API key — copy it now</AlertTitle>
                <AlertDescription className="flex flex-col gap-2">
                  <div className="flex items-center gap-2">
                    <Input readOnly value={generatedKey} className="font-mono" aria-label="Generated API key" />
                    <Button type="button" variant="outline" size="sm" onClick={() => void copyKey()}>
                      <Copy data-icon="inline-start" />
                      Copy
                    </Button>
                  </div>
                  <p>
                    Use it with base URL <code>{settings.baseUrl}/v1</code> and header <code>Authorization: Bearer {generatedKey}</code> (e.g. in
                    SillyTavern or any OpenAI-compatible client). It is valid immediately and kept in <code>api_tokens.yml</code> on the server —
                    remove that line there to revoke it.
                  </p>
                </AlertDescription>
              </Alert>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Encode</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Tabs defaultValue="text">
              <TabsList>
                <TabsTrigger value="text">Text</TabsTrigger>
                <TabsTrigger value="chat">Chat messages</TabsTrigger>
              </TabsList>
              <TabsContent value="text" className="flex flex-col gap-3">
                <Field>
                  <FieldLabel>Text</FieldLabel>
                  <Textarea rows={3} value={encText} onChange={(e) => setEncText(e.target.value)} />
                </Field>
                <ToggleGroup idPrefix="enc-text" value={encToggles} onChange={setEncToggles} />
                <div>
                  <Button onClick={() => void encode('text')}>Encode text</Button>
                </div>
              </TabsContent>
              <TabsContent value="chat" className="flex flex-col gap-3">
                <Field>
                  <FieldLabel>Chat messages (JSON array)</FieldLabel>
                  <Textarea rows={4} className="font-mono" value={encMessages} onChange={(e) => setEncMessages(e.target.value)} placeholder={'[{"role":"user","content":"Hello"}]'} />
                </Field>
                <Field>
                  <FieldLabel>Template vars (JSON, optional)</FieldLabel>
                  <Textarea rows={2} className="font-mono" value={encVars} onChange={(e) => setEncVars(e.target.value)} />
                </Field>
                <ToggleGroup idPrefix="enc-chat" value={encToggles} onChange={setEncToggles} />
                <div>
                  <Button onClick={() => void encode('chat')}>Encode messages</Button>
                </div>
              </TabsContent>
            </Tabs>
            {encError ? <FieldError>{encError}</FieldError> : null}
            {encOut ? (
              <div className="flex flex-col gap-1">
                <p className="text-sm">length: {encOut.length}</p>
                <pre className="bg-muted overflow-auto rounded-md p-3 text-xs whitespace-pre-wrap">{encOut.tokens.join(', ')}</pre>
              </div>
            ) : null}
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Decode</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Field>
              <FieldLabel>Token ids (comma/space separated)</FieldLabel>
              <Input value={decIds} onChange={(e) => setDecIds(e.target.value)} placeholder="9707, 187" />
              {decError ? <FieldError>{decError}</FieldError> : null}
            </Field>
            <ToggleGroup idPrefix="dec" value={decToggles} onChange={setDecToggles} />
            <div>
              <Button onClick={() => void decode()}>Decode</Button>
            </div>
            {decOut ? <pre className="bg-muted overflow-auto rounded-md p-3 text-xs whitespace-pre-wrap">{decOut}</pre> : null}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
