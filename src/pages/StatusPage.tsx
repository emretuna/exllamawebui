import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { toast } from 'sonner'
import { api, apiJson, describeError } from '@/api/client'
import type { StatusJob, StatusResponse } from '@/api/types'
import { useApp } from '@/appContext'
import PageHeader from '@/components/PageHeader'
import LiveStatus from '@/components/status/LiveStatus'
import JobInspectorSheet from '@/components/status/JobInspectorSheet'
import ModelsPanel from '@/components/status/ModelsPanel'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { appendStatusSample, throughputSeries } from '@/lib/statusSamples'

export default function StatusPage() {
  const { isAdmin } = useApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') === 'models' ? 'models' : 'live'
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [samples, setSamples] = useState<Parameters<typeof appendStatusSample>[0]>([])
  const [inspectorJob, setInspectorJob] = useState<StatusJob | null>(null)
  const inFlightRef = useRef<AbortController | null>(null)

  // Single-flight: a slow backend never overlaps polls, and an unmount aborts the request.
  const fetchStatus = useCallback(async () => {
    if (inFlightRef.current) return
    const ctrl = new AbortController()
    inFlightRef.current = ctrl
    try {
      const s = await apiJson<StatusResponse>('/v1/status', { signal: ctrl.signal })
      if (ctrl.signal.aborted) return
      setStatus(s)
      setError(null)
      setSamples((prev) => appendStatusSample(prev, { t: Date.now(), gen: s.generated_tokens, pre: s.prefilled_tokens }))
    } catch (e) {
      // Keep the last good status and measurements on temporary failures.
      if (!ctrl.signal.aborted) setError(describeError(e))
    } finally {
      if (inFlightRef.current === ctrl) inFlightRef.current = null
    }
  }, [])

  useEffect(() => {
    let stopped = false
    let timer: number | null = null
    // Recursive timeout instead of an interval: the next poll starts only after this one settles.
    const loop = async () => {
      if (stopped) return
      if (!document.hidden) await fetchStatus()
      if (stopped) return
      timer = window.setTimeout(() => void loop(), 1000)
    }
    void loop()
    return () => {
      stopped = true
      if (timer !== null) window.clearTimeout(timer)
      inFlightRef.current?.abort()
      inFlightRef.current = null
    }
  }, [fetchStatus])

  const series = useMemo(() => throughputSeries(samples), [samples])

  const cancelJob = async (job: StatusJob) => {
    try {
      await api(`/v1/status/jobs/${encodeURIComponent(job.request_id)}/cancel`, { method: 'POST', body: {} })
      toast.success('Job cancelled')
      void fetchStatus()
    } catch (e) {
      toast.error(describeError(e))
    }
  }

  const canInspect = isAdmin && status?.job_text !== false

  return (
    <div>
        <PageHeader title="Server & models" description="Live status, jobs, loading models, and adding new ones from Hugging Face." />
      {error ? (
        <Alert variant="destructive" className="mb-4">
          <AlertTitle>Status unavailable</AlertTitle>
          <AlertDescription className="whitespace-pre-wrap">{error}</AlertDescription>
        </Alert>
      ) : null}
      <Tabs value={tab} onValueChange={(v) => setSearchParams(v === 'models' ? { tab: 'models' } : {})}>
        <TabsList>
          <TabsTrigger value="live">Live status</TabsTrigger>
          <TabsTrigger value="models">Models</TabsTrigger>
        </TabsList>
        <TabsContent value="live">
          {status ? (
            <LiveStatus status={status} series={series} canInspect={canInspect} isAdmin={isAdmin} onInspect={setInspectorJob} onCancel={(j) => void cancelJob(j)} />
          ) : error ? null : (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>Loading status…</EmptyTitle>
              </EmptyHeader>
            </Empty>
          )}
        </TabsContent>
        <TabsContent value="models">
          <ModelsPanel status={status} />
        </TabsContent>
      </Tabs>
      <JobInspectorSheet job={inspectorJob} isAdmin={isAdmin} onOpenChange={(open) => !open && setInspectorJob(null)} onCancel={(j) => void cancelJob(j)} />
    </div>
  )
}
