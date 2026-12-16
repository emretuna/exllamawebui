import { useCallback, useEffect, useMemo, useState } from 'react'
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

interface Sample {
  t: number
  gen: number
  pre: number
}

export default function StatusPage() {
  const { isAdmin } = useApp()
  const [searchParams, setSearchParams] = useSearchParams()
  const tab = searchParams.get('tab') === 'models' ? 'models' : 'live'
  const [status, setStatus] = useState<StatusResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [samples, setSamples] = useState<Sample[]>([])
  const [inspectorJob, setInspectorJob] = useState<StatusJob | null>(null)

  const fetchStatus = useCallback(async () => {
    try {
      const s = await apiJson<StatusResponse>('/v1/status')
      setStatus(s)
      setError(null)
      const now = Date.now()
      setSamples((prev) => [...prev, { t: now, gen: s.generated_tokens, pre: s.prefilled_tokens }].slice(-300))
    } catch (e) {
      setError(describeError(e))
    }
  }, [])

  useEffect(() => {
    void fetchStatus()
    const id = setInterval(() => {
      if (!document.hidden) void fetchStatus()
    }, 1000)
    return () => clearInterval(id)
  }, [fetchStatus])

  const series = useMemo(() => {
    const gen: number[] = []
    const pre: number[] = []
    for (let i = 1; i < samples.length; i++) {
      const dt = (samples[i].t - samples[i - 1].t) / 1000
      if (dt > 0) {
        gen.push((samples[i].gen - samples[i - 1].gen) / dt)
        pre.push((samples[i].pre - samples[i - 1].pre) / dt)
      } else {
        gen.push(0)
        pre.push(0)
      }
    }
    return { gen, pre }
  }, [samples])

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
