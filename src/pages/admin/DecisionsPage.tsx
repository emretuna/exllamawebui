import { useState } from 'react'
import { toast } from 'sonner'
import { Plus, X } from 'lucide-react'
import { apiJson, describeError } from '@/api/client'
import type { DecisionQuestion, DecisionResponse } from '@/api/types'
import PageHeader from '@/components/PageHeader'
import ToggleField from '@/components/ToggleField'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Field, FieldError, FieldLabel } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { Textarea } from '@/components/ui/textarea'

export default function DecisionsPage() {
  const [inputText, setInputText] = useState('')
  const [asChat, setAsChat] = useState(false)
  const [inputError, setInputError] = useState<string | null>(null)
  const [model, setModel] = useState('')
  const [questions, setQuestions] = useState<DecisionQuestion[]>([{ type: 'predicate', instructions: 'Is the sky blue?' }])
  const [out, setOut] = useState<DecisionResponse | null>(null)
  const [error, setError] = useState<string | null>(null)

  const updateQuestion = (i: number, q: DecisionQuestion) => setQuestions((qs) => qs.map((x, xi) => (xi === i ? q : x)))

  const changeType = (i: number, t: DecisionQuestion['type']) => {
    const cur = questions[i]
    const base = { instructions: cur.instructions, name: cur.name }
    if (t === 'predicate') updateQuestion(i, { type: 'predicate', ...base })
    else if (t === 'choice') updateQuestion(i, { type: 'choice', ...base, choices: [{ value: 'yes' }, { value: 'no' }] })
    else updateQuestion(i, { type: 'score', ...base, levels: [{ label: 'low' }, { label: 'high' }] })
  }

  const submit = async () => {
    setError(null)
    setOut(null)
    setInputError(null)
    for (const q of questions) {
      if (q.type === 'choice') {
        if (q.choices.length < 2 || q.choices.length > 26) {
          setError('Choice questions need 2–26 choices')
          return
        }
        const values = q.choices.map((c) => String(c.value))
        if (new Set(values).size !== values.length) {
          setError('Choice values must be distinct')
          return
        }
      }
      if (q.type === 'score' && (q.levels.length < 2 || q.levels.length > 10)) {
        setError('Score questions need 2–10 levels')
        return
      }
    }
    if (questions.length < 1) {
      setError('Add at least one question')
      return
    }
    let input: unknown = inputText
    if (asChat) {
      let parsed: unknown
      try {
        parsed = JSON.parse(inputText) as unknown
      } catch (e) {
        setInputError(`Invalid JSON: ${e instanceof Error ? e.message : String(e)}`)
        return
      }
      const valid =
        Array.isArray(parsed) &&
        parsed.every(
          (m) => m !== null && typeof m === 'object' && !Array.isArray(m) && 'role' in m && m.role === 'user' && 'content' in m,
        )
      if (!valid) {
        setInputError('Expected a JSON array of { "role": "user", "content": … } messages')
        return
      }
      input = parsed
    }
    try {
      const r = await apiJson<DecisionResponse>('/v1/decisions', {
        method: 'POST',
        body: { input, questions, ...(model.trim() ? { model: model.trim() } : {}) },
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
      <PageHeader title="Decisions" description="Ask predicate, choice, and score questions about an input." />
      <div className="flex flex-col gap-4">
        {error ? (
          <Alert variant="destructive">
            <AlertTitle>Decisions failed</AlertTitle>
            <AlertDescription className="whitespace-pre-wrap">{error}</AlertDescription>
          </Alert>
        ) : null}
        <Card>
          <CardContent className="flex flex-col gap-3 pt-4">
            <Field>
              <FieldLabel>{asChat ? 'Input (JSON array of chat messages)' : 'Input'}</FieldLabel>
              <Textarea
                rows={4}
                value={inputText}
                placeholder={asChat ? '[{"role":"user","content":"…"}]' : 'Text the questions are about'}
                onChange={(e) => setInputText(e.target.value)}
              />
              {inputError ? <FieldError>{inputError}</FieldError> : null}
            </Field>
            <ToggleField id="dec-as-chat" label="Send as chat messages" checked={asChat} onCheckedChange={setAsChat} />
            <Field className="w-72">
              <FieldLabel>Model (optional)</FieldLabel>
              <Input value={model} onChange={(e) => setModel(e.target.value)} placeholder="loaded model" />
            </Field>
          </CardContent>
        </Card>

        {questions.map((q, i) => (
          <Card key={i}>
            <CardHeader className="flex-row items-center gap-2 space-y-0">
              <CardTitle className="flex-1">Question {i + 1}</CardTitle>
              <Button variant="ghost" size="icon-sm" aria-label="Remove question" onClick={() => setQuestions(questions.filter((_, xi) => xi !== i))}>
                <X />
              </Button>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              <div className="flex flex-wrap gap-2">
                <Select value={q.type} onValueChange={(v) => changeType(i, v as DecisionQuestion['type'])}>
                  <SelectTrigger className="w-40">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="predicate">predicate</SelectItem>
                    <SelectItem value="choice">choice</SelectItem>
                    <SelectItem value="score">score</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  className="flex-1"
                  placeholder="instructions"
                  value={q.instructions}
                  onChange={(e) => updateQuestion(i, { ...q, instructions: e.target.value })}
                />
                <Input
                  className="w-44"
                  placeholder="name (optional)"
                  value={q.name ?? ''}
                  onChange={(e) => updateQuestion(i, { ...q, name: e.target.value || undefined })}
                />
              </div>
              {q.type === 'choice' ? (
                <div className="flex flex-col gap-2">
                  {q.choices.map((c, ci) => (
                    <div key={ci} className="flex gap-2">
                      <Input
                        placeholder={`choice ${ci + 1} value`}
                        value={String(c.value)}
                        onChange={(e) =>
                          updateQuestion(i, {
                            ...q,
                            choices: q.choices.map((cc, cci) => (cci === ci ? { ...cc, value: e.target.value } : cc)),
                          })
                        }
                      />
                      <Button
                        variant="outline"
                        size="icon-sm"
                        aria-label="Remove choice"
                        onClick={() => updateQuestion(i, { ...q, choices: q.choices.filter((_, cci) => cci !== ci) })}
                      >
                        <X />
                      </Button>
                    </div>
                  ))}
                  <div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={q.choices.length >= 26}
                      onClick={() => updateQuestion(i, { ...q, choices: [...q.choices, { value: `opt${q.choices.length + 1}` }] })}
                    >
                      <Plus /> choice
                    </Button>
                  </div>
                </div>
              ) : null}
              {q.type === 'score' ? (
                <div className="flex flex-col gap-2">
                  {q.levels.map((lv, li) => (
                    <div key={li} className="flex gap-2">
                      <Input
                        placeholder={`level ${li + 1} label`}
                        value={lv.label}
                        onChange={(e) =>
                          updateQuestion(i, {
                            ...q,
                            levels: q.levels.map((ll, lli) => (lli === li ? { label: e.target.value } : ll)),
                          })
                        }
                      />
                      <Button
                        variant="outline"
                        size="icon-sm"
                        aria-label="Remove level"
                        disabled={q.levels.length <= 2}
                        onClick={() => updateQuestion(i, { ...q, levels: q.levels.filter((_, lli) => lli !== li) })}
                      >
                        <X />
                      </Button>
                    </div>
                  ))}
                  <div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={q.levels.length >= 10}
                      onClick={() => updateQuestion(i, { ...q, levels: [...q.levels, { label: `level${q.levels.length + 1}` }] })}
                    >
                      <Plus /> level
                    </Button>
                  </div>
                </div>
              ) : null}
            </CardContent>
          </Card>
        ))}

        <div className="flex gap-2">
          <Button variant="outline" onClick={() => setQuestions([...questions, { type: 'predicate', instructions: '' }])}>
            <Plus /> question
          </Button>
          <Button onClick={() => void submit()}>Run decisions</Button>
        </div>

        {out ? (
          <Card>
            <CardHeader>
              <CardTitle>Answers</CardTitle>
            </CardHeader>
            <CardContent className="flex flex-col gap-3">
              {out.answers.map((a, i) => (
                <div key={i} className="flex flex-col gap-1">
                  {a.type === 'predicate' ? (
                    <p>
                      Q{i + 1} predicate: <strong>{(a.probability * 100).toFixed(1)}%</strong>
                    </p>
                  ) : null}
                  {a.type === 'choice' ? (
                    <>
                      <p>
                        Q{i + 1} choice: <strong>{String(a.choice)}</strong> (confidence {(a.confidence * 100).toFixed(1)}%)
                      </p>
                      {a.probabilities.map((p, pi) => (
                        <div key={pi} className="flex items-center gap-2">
                          <span className="w-36 truncate text-sm">{String(p.value)}</span>
                          <div className="h-2.5 flex-1 overflow-hidden rounded bg-muted">
                            <div className="h-full bg-primary" style={{ width: `${p.probability * 100}%` }} />
                          </div>
                          <span className="w-14 text-sm tabular-nums">{(p.probability * 100).toFixed(1)}%</span>
                        </div>
                      ))}
                    </>
                  ) : null}
                  {a.type === 'score' ? (
                    <p>
                      Q{i + 1} score: <strong>{a.score.toFixed(2)}</strong> (confidence {(a.confidence * 100).toFixed(1)}%)
                    </p>
                  ) : null}
                </div>
              ))}
              <p className="text-sm text-muted-foreground">usage: {JSON.stringify(out.usage)}</p>
            </CardContent>
          </Card>
        ) : null}
      </div>
    </div>
  )
}
