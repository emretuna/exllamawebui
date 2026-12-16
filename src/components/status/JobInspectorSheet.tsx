import { useEffect, useRef, useState } from 'react'
import { ApiError, apiJson, describeError } from '@/api/client'
import type { StatusJob, StatusJobText } from '@/api/types'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet'

export default function JobInspectorSheet({
  job,
  isAdmin,
  onOpenChange,
  onCancel,
}: {
  job: StatusJob | null
  isAdmin: boolean
  onOpenChange: (open: boolean) => void
  onCancel: (job: StatusJob) => void
}) {
  const [prompt, setPrompt] = useState<string | null>(null)
  const [text, setText] = useState('')
  const [finished, setFinished] = useState(false)
  const [gone, setGone] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const offsetRef = useRef(0)
  const promptRequestedRef = useRef(false)

  const jobId = job?.request_id ?? null

  useEffect(() => {
    if (!jobId || finished) return
    setPrompt(null)
    setText('')
    setFinished(false)
    setGone(false)
    setError(null)
    offsetRef.current = 0
    promptRequestedRef.current = false
    const controller = new AbortController()
    let stopped = false

    const poll = async () => {
      const wantPrompt = !promptRequestedRef.current
      if (wantPrompt) promptRequestedRef.current = true
      try {
        const r = await apiJson<StatusJobText>(
          `/v1/status/jobs/${encodeURIComponent(jobId)}?offset=${offsetRef.current}${wantPrompt ? '&prompt=true' : ''}`,
          { signal: controller.signal },
        )
        if (stopped) return
        offsetRef.current = r.offset
        setText((cur) => cur + r.text)
        if (r.prompt != null) setPrompt(r.prompt)
        if (r.finished) setFinished(true)
        setError(null)
      } catch (e) {
        if (stopped || controller.signal.aborted) return
        if (e instanceof ApiError && e.status === 404) {
          setFinished(true)
          setGone(true)
        } else {
          setError(describeError(e))
        }
      }
    }

    void poll()
    const id = setInterval(() => void poll(), 800)
    return () => {
      stopped = true
      controller.abort()
      clearInterval(id)
    }
  }, [jobId, finished])

  const open = job !== null
  return (
    <Sheet
      open={open}
      onOpenChange={(o) => {
        if (!o) onOpenChange(false)
      }}
    >
      <SheetContent side="right" className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>Job {jobId ?? ''}</SheetTitle>
          <SheetDescription>{job?.label ?? ''}</SheetDescription>
        </SheetHeader>
        <div className="flex flex-col gap-4 px-4 pb-4">
          {error ? (
            <Alert variant="destructive">
              <AlertTitle>Could not load job text</AlertTitle>
              <AlertDescription className="whitespace-pre-wrap">{error}</AlertDescription>
            </Alert>
          ) : null}
          {gone ? <p className="text-sm text-muted-foreground">No longer kept</p> : null}
          {prompt != null ? (
            <div>
              <h3 className="mb-1 text-sm font-medium">Prompt</h3>
              <div className="typeset typeset-notes">
                <pre className="overflow-auto whitespace-pre-wrap">{prompt}</pre>
              </div>
            </div>
          ) : null}
          <div>
            <h3 className="mb-1 text-sm font-medium">Generated text</h3>
            <div className="typeset typeset-notes">
              <pre className="max-h-[50vh] overflow-auto whitespace-pre-wrap">{text || '(empty)'}</pre>
            </div>
          </div>
          {finished && !gone ? <p className="text-sm text-muted-foreground">Finished</p> : null}
          {isAdmin && job?.can_cancel ? (
            <Button variant="destructive" onClick={() => job && onCancel(job)}>
              Cancel job
            </Button>
          ) : null}
        </div>
      </SheetContent>
    </Sheet>
  )
}
