import { useState } from 'react'
import { toast } from 'sonner'
import { Plus, X } from 'lucide-react'
import { apiJson, describeError } from '@/api/client'
import type { SystemOneResponse } from '@/api/types'
import JsonView from '@/components/JsonView'
import PageHeader from '@/components/PageHeader'
import ToggleField from '@/components/ToggleField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Textarea } from '@/components/ui/textarea'

interface QuestionRow {
  name: string
  type: string
  instructions: string
  criteria: string
}

export default function SystemOnePage() {
  const [stateText, setStateText] = useState('')
  const [stateIsJson, setStateIsJson] = useState(false)
  const [stateError, setStateError] = useState<string | null>(null)
  const [instructions, setInstructions] = useState('')
  const [model, setModel] = useState('')
  const [kwargsText, setKwargsText] = useState('')
  const [kwargsError, setKwargsError] = useState<string | null>(null)
  const [rows, setRows] = useState<QuestionRow[]>([{ name: 'q1', type: 'choice', instructions: '', criteria: '{"yes": "Yes", "no": "No"}' }])
  const [out, setOut] = useState<SystemOneResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const updateRow = (i: number, patch: Partial<QuestionRow>) => setRows((rs) => rs.map((r, ri) => (ri === i ? { ...r, ...patch } : r)))

  const submit = async () => {
    setError(null)
    setOut(null)
    setStateError(null)
    setKwargsError(null)
    let state: unknown = stateText
    if (stateIsJson) {
      try {
        state = JSON.parse(stateText) as unknown
      } catch (e) {
        setStateError(`Invalid JSON state: ${e instanceof Error ? e.message : String(e)}`)
        return
      }
    }
    let chatTemplateKwargs: unknown
    if (kwargsText.trim()) {
      try {
        chatTemplateKwargs = JSON.parse(kwargsText) as unknown
      } catch (e) {
        setKwargsError(`Invalid JSON: ${e instanceof Error ? e.message : String(e)}`)
        return
      }
    }
    const qs: Record<string, { type: string; instructions: string; criteria?: unknown }> = {}
    for (const q of rows) {
      if (!q.name.trim()) {
        setError('Every SystemOne question needs a name')
        return
      }
      let criteria: unknown
      if (q.criteria.trim()) {
        try {
          criteria = JSON.parse(q.criteria) as unknown
        } catch {
          setError(`Invalid criteria JSON for ${q.name}`)
          return
        }
      }
      qs[q.name] = { type: q.type, instructions: q.instructions, ...(criteria !== undefined ? { criteria } : {}) }
    }
    try {
      const body: Record<string, unknown> = { state, questions: qs }
      if (instructions.trim()) body.instructions = instructions
      if (model.trim()) body.model = model.trim()
      if (chatTemplateKwargs !== undefined) body.chat_template_kwargs = chatTemplateKwargs
      setOut(await apiJson<SystemOneResponse>('/v1/systemone', { method: 'POST', body }))
    } catch (e) {
      const msg = describeError(e)
      setError(msg)
      toast.error(msg)
    }
  }

  const diagnostics = out ? Object.entries(out.diagnostics ?? {}) : []

  return (
    <div>
      <PageHeader title="SystemOne" description="Ask named choice, score, and noul questions over a state." />
      <div className="flex flex-col gap-4">
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>SystemOne failed</AlertTitle>
            <AlertDescription className="whitespace-pre-wrap">{error}</AlertDescription>
          </Alert>
        ) : null}
        <Card>
          <CardContent className="flex flex-col gap-3 pt-4">
            <Field>
              <FieldLabel>State</FieldLabel>
              <Textarea rows={4} value={stateText} onChange={(e) => setStateText(e.target.value)} />
              {stateError ? <FieldError>{stateError}</FieldError> : null}
            </Field>
            <ToggleField id="so-state-json" label="State is JSON" checked={stateIsJson} onCheckedChange={setStateIsJson} />
            <Field>
              <FieldLabel>Global instructions (optional)</FieldLabel>
              <Input value={instructions} onChange={(e) => setInstructions(e.target.value)} />
            </Field>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field>
                <FieldLabel>Model (optional)</FieldLabel>
                <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder="loaded model" />
              </Field>
              <Field>
                <FieldLabel>chat_template_kwargs (JSON, optional)</FieldLabel>
                <Input value={kwargsText} className="font-mono" onChange={(e) => setKwargsText(e.target.value)} placeholder='{"key": "value"}' />
                {kwargsError ? <FieldError>{kwargsError}</FieldError> : null}
              </Field>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle>Questions</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            {rows.map((q, i) => (
              <div key={i} className="flex flex-wrap items-start gap-2">
                <Input className="w-32" placeholder="name" value={q.name} onChange={(e) => updateRow(i, { name: e.target.value })} />
                <Select value={q.type} onValueChange={(v) => updateRow(i, { type: v })}>
                  <SelectTrigger className="w-32">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="choice">choice</SelectItem>
                    <SelectItem value="score">score</SelectItem>
                    <SelectItem value="noul">noul</SelectItem>
                  </SelectContent>
                </Select>
                <Input className="min-w-48 flex-1" placeholder="instructions" value={q.instructions} onChange={(e) => updateRow(i, { instructions: e.target.value })} />
                <Input className="min-w-48 flex-1 font-mono" placeholder="criteria JSON" value={q.criteria} onChange={(e) => updateRow(i, { criteria: e.target.value })} />
                <Button variant="ghost" size="icon-sm" aria-label="Remove question" onClick={() => setRows(rows.filter((_, ri) => ri !== i))}>
                  <X />
                </Button>
              </div>
            ))}
            <div className="flex gap-2">
              <Button variant="outline" onClick={() => setRows([...rows, { name: `q${rows.length + 1}`, type: 'choice', instructions: '', criteria: '{}' }])}>
                <Plus /> question
              </Button>
              <Button onClick={() => void submit()}>Run SystemOne</Button>
            </div>
          </CardContent>
        </Card>

        {out ? (
          <div className="flex flex-col gap-4">
            <Card>
              <CardHeader>
                <CardTitle>Answers</CardTitle>
              </CardHeader>
              <CardContent>
                <JsonView value={out.answers} />
              </CardContent>
            </Card>
            <Card>
              <CardHeader>
                <CardTitle>Diagnostics</CardTitle>
              </CardHeader>
              <CardContent>
                {diagnostics.length === 0 ? (
                  <p className="text-sm text-muted-foreground">No diagnostics returned.</p>
                ) : (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Question</TableHead>
                        <TableHead>label_mass</TableHead>
                        <TableHead>argmax_is_label</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {diagnostics.map(([name, d]) => (
                        <TableRow key={name}>
                          <TableCell>{name}</TableCell>
                          <TableCell>{d.label_mass.toFixed(4)}</TableCell>
                          <TableCell>{String(d.argmax_is_label)}</TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                )}
              </CardContent>
            </Card>
          </div>
        ) : null}
      </div>
    </div>
  )
}
