import { useState } from 'react'
import { toast } from 'sonner'
import { RefreshCw } from 'lucide-react'
import { api, apiJson, describeError } from '@/api/client'
import type { EmbeddingsResponse, ModelCard, ModelList } from '@/api/types'
import { useAdminGate } from '@/appContext'
import PageHeader from '@/components/PageHeader'
import { useFetch } from '@/hooks/useFetch'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'

const UNSET = 'unset'

export default function EmbeddingsPage() {
  const { gate } = useAdminGate()
  const embList = useFetch<ModelList>('/v1/model/embedding/list')
  const embCurrent = useFetch<ModelCard>('/v1/model/embedding')
  const [sel, setSel] = useState(UNSET)
  const [device, setDevice] = useState('')
  const [input, setInput] = useState('')
  const [encoding, setEncoding] = useState('float')
  const [model, setModel] = useState('')
  const [out, setOut] = useState<EmbeddingsResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const refreshAll = () => {
    void embList.refresh()
    void embCurrent.refresh()
  }

  const loadEmb = async () => {
    setError(null)
    try {
      await api('/v1/model/embedding/load', {
        method: 'POST',
        body: { embedding_model_name: sel, ...(device.trim() ? { embeddings_device: device.trim() } : {}) },
      })
      toast.success(`Embedding model loaded: ${sel}`)
      void embCurrent.refresh()
    } catch (e) {
      const msg = describeError(e)
      setError(msg)
      toast.error(msg)
    }
  }

  const unloadEmb = async () => {
    setError(null)
    try {
      await api('/v1/model/embedding/unload', { method: 'POST', body: {} })
      toast.success('Embedding model unloaded')
      void embCurrent.refresh()
    } catch (e) {
      const msg = describeError(e)
      setError(msg)
      toast.error(msg)
    }
  }

  const embed = async () => {
    setError(null)
    setOut(null)
    try {
      const r = await apiJson<EmbeddingsResponse>('/v1/embeddings', {
        method: 'POST',
        body: {
          input: input.split('\n').filter((l) => l.length > 0),
          encoding_format: encoding,
          ...(model.trim() ? { model: model.trim() } : {}),
        },
      })
      setOut(r)
    } catch (e) {
      const msg = describeError(e)
      setError(msg)
      toast.error(msg)
    }
  }

  return (
    <div>
      <PageHeader
        title="Embeddings"
        description="Embedding models and the embeddings tester."
        actions={
          <Button variant="outline" onClick={refreshAll}>
            <RefreshCw /> Refresh
          </Button>
        }
      />
      <div className="flex flex-col gap-4">
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Embeddings error</AlertTitle>
            <AlertDescription className="whitespace-pre-wrap">{error}</AlertDescription>
          </Alert>
        ) : null}
        <Card>
          <CardHeader>
            <CardTitle>Embedding model</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <p className="text-sm">
              Loaded: <strong>{embCurrent.data?.id ?? '(none)'}</strong>
            </p>
            <div className="flex flex-wrap items-end gap-2">
              <Field className="w-72">
                <FieldLabel>Model</FieldLabel>
                <Select value={sel} onValueChange={setSel}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={UNSET}>— pick model —</SelectItem>
                    {(embList.data?.data ?? []).map((m) => (
                      <SelectItem key={m.id} value={m.id}>
                        {m.id}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </Field>
              <Field className="w-64">
                <FieldLabel>Device (optional)</FieldLabel>
                <Input value={device} onChange={(e) => setDevice(e.target.value)} placeholder="e.g. cuda:0 — empty uses the server default" />
              </Field>
              <Button {...gate} disabled={gate.disabled || sel === UNSET} onClick={() => void loadEmb()}>
                Load
              </Button>
              <Button variant="outline" {...gate} onClick={() => void unloadEmb()}>
                Unload
              </Button>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Tester</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Field>
              <FieldLabel>Input (one text per line)</FieldLabel>
              <Textarea rows={3} value={input} onChange={(e) => setInput(e.target.value)} />
            </Field>
            <div className="flex flex-wrap items-end gap-2">
              <Field className="w-44">
                <FieldLabel>Encoding format</FieldLabel>
                <Select value={encoding} onValueChange={setEncoding}>
                  <SelectTrigger className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="float">float</SelectItem>
                    <SelectItem value="base64">base64</SelectItem>
                  </SelectContent>
                </Select>
              </Field>
              <Field className="w-64">
                <FieldLabel>Model (optional)</FieldLabel>
                <Input value={model} onChange={(e) => setModel(e.target.value)} />
              </Field>
              <Button onClick={() => void embed()}>Embed</Button>
            </div>
            {out ? (
              <div className="flex flex-col gap-2">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>#</TableHead>
                      <TableHead>Dimension</TableHead>
                      <TableHead>First values</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {out.data.map((d, i) => (
                      <TableRow key={i}>
                        <TableCell>{i}</TableCell>
                        <TableCell>{Array.isArray(d.embedding) ? d.embedding.length : 'base64'}</TableCell>
                        <TableCell className="font-mono text-xs">
                          {Array.isArray(d.embedding) ? d.embedding.slice(0, 5).map((n) => n.toFixed(4)).join(', ') : `${String(d.embedding).slice(0, 60)}…`}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
                <p className="text-sm text-muted-foreground">usage: {JSON.stringify(out.usage)}</p>
              </div>
            ) : null}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
