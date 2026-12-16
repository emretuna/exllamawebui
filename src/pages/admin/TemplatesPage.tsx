import { useState } from 'react'
import { toast } from 'sonner'
import { RefreshCw } from 'lucide-react'
import { api, apiJson, describeError } from '@/api/client'
import type { TemplateList } from '@/api/types'
import { useAdminGate } from '@/appContext'
import AsyncPanel from '@/components/AsyncPanel'
import PageHeader from '@/components/PageHeader'
import ToggleField from '@/components/ToggleField'
import { useFetch } from '@/hooks/useFetch'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'

export default function TemplatesPage() {
  const { gate } = useAdminGate()
  const templates = useFetch<TemplateList>('/v1/templates')
  const [switchedTo, setSwitchedTo] = useState<string | null>(null)
  const [sys, setSys] = useState('')
  const [user, setUser] = useState('')
  const [addGen, setAddGen] = useState(true)
  const [varsText, setVarsText] = useState('')
  const [varsError, setVarsError] = useState<string | null>(null)
  const [previewOut, setPreviewOut] = useState('')
  const [previewError, setPreviewError] = useState<string | null>(null)

  const switchTemplate = async (name: string) => {
    try {
      await api('/v1/template/switch', { method: 'POST', body: { prompt_template_name: name } })
      setSwitchedTo(name)
      toast.success(`Switched template to ${name}`)
    } catch (e) {
      toast.error(describeError(e))
    }
  }

  const unloadTemplate = async () => {
    try {
      await api('/v1/template/unload', { method: 'POST', body: {} })
      setSwitchedTo(null)
      toast.success('Template unloaded')
    } catch (e) {
      toast.error(describeError(e))
    }
  }

  const onVarsChange = (raw: string) => {
    setVarsText(raw)
    if (!raw.trim()) {
      setVarsError(null)
      return
    }
    try {
      JSON.parse(raw) as unknown
      setVarsError(null)
    } catch (e) {
      setVarsError(`Invalid JSON: ${e instanceof Error ? e.message : String(e)}`)
    }
  }

  const preview = async () => {
    setPreviewError(null)
    setPreviewOut('')
    const body: Record<string, unknown> = {
      messages: [
        { role: 'system', content: sys },
        { role: 'user', content: user },
      ],
      add_generation_prompt: addGen,
    }
    if (varsText.trim()) {
      try {
        body.template_vars = JSON.parse(varsText) as unknown
      } catch (e) {
        setVarsError(`Invalid JSON: ${e instanceof Error ? e.message : String(e)}`)
        return
      }
    }
    try {
      const r = await apiJson<{ prompt: string }>('/v1/apply-template', { method: 'POST', body })
      setPreviewOut(r.prompt)
    } catch (e) {
      setPreviewError(describeError(e))
    }
  }

  return (
    <div>
      <PageHeader
        title="Templates"
        description="Chat prompt templates and the apply-template preview."
        actions={
          <>
            <Button variant="outline" onClick={() => void templates.refresh()}>
              <RefreshCw /> Refresh
            </Button>
            <Button variant="outline" {...gate} onClick={() => void unloadTemplate()}>
              Unload template
            </Button>
          </>
        }
      />
      <div className="flex flex-col gap-4">
        <AsyncPanel
          loading={templates.loading}
          error={templates.error}
          empty={templates.data && templates.data.data.length === 0 ? true : undefined}
          onRetry={() => void templates.refresh()}
        >
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Name</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(templates.data?.data ?? []).map((t) => (
                <TableRow key={t}>
                  <TableCell>{t}</TableCell>
                  <TableCell>{switchedTo === t ? <Badge>Switched here</Badge> : null}</TableCell>
                  <TableCell>
                    <Button {...gate} size="sm" onClick={() => void switchTemplate(t)}>
                      Switch
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </AsyncPanel>

        <Card>
          <CardHeader>
            <CardTitle>Apply-template preview</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <Field>
              <FieldLabel>System</FieldLabel>
              <Input value={sys} onChange={(e) => setSys(e.target.value)} />
            </Field>
            <Field>
              <FieldLabel>User</FieldLabel>
              <Input value={user} onChange={(e) => setUser(e.target.value)} />
            </Field>
            <ToggleField id="tpl-add-gen" label="add_generation_prompt" checked={addGen} onCheckedChange={setAddGen} />
            <Field>
              <FieldLabel>Template vars (JSON, optional)</FieldLabel>
              <Textarea rows={2} value={varsText} onChange={(e) => onVarsChange(e.target.value)} />
              {varsError ? <FieldError>{varsError}</FieldError> : null}
            </Field>
            <div>
              <Button disabled={Boolean(varsError)} onClick={() => void preview()}>
                Preview
              </Button>
            </div>
            {previewError ? (
              <Alert variant="destructive">
                <AlertTitle>Preview failed</AlertTitle>
                <AlertDescription className="whitespace-pre-wrap">{previewError}</AlertDescription>
              </Alert>
            ) : null}
            {previewOut ? <pre className="bg-muted overflow-auto rounded-md p-3 text-xs whitespace-pre-wrap">{previewOut}</pre> : null}
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
