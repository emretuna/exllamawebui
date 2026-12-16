import { useState } from 'react'
import { toast } from 'sonner'
import { apiText, describeError } from '@/api/client'
import PageHeader from '@/components/PageHeader'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

export default function MetricsPage() {
  const [metrics, setMetrics] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  const fetchMetrics = async () => {
    setError(null)
    setBusy(true)
    try {
      setMetrics(await apiText('/metrics'))
    } catch (e) {
      setMetrics('')
      const msg = describeError(e)
      setError(msg)
      toast.error(msg)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <PageHeader
        title="Metrics"
        description="Prometheus metrics from the server."
        actions={
          <Button disabled={busy} onClick={() => void fetchMetrics()}>
            {busy ? 'Fetching…' : 'Fetch /metrics'}
          </Button>
        }
      />
      {error ? (
        <Alert variant="destructive">
          <AlertTitle>Could not fetch metrics</AlertTitle>
          <AlertDescription className="whitespace-pre-wrap">
            {error}
            {'\n'}Set enable_metrics: true under network in config.yml and restart.
          </AlertDescription>
        </Alert>
      ) : null}
      {metrics ? <pre className="bg-muted mt-4 overflow-auto rounded-md p-3 text-xs whitespace-pre-wrap">{metrics}</pre> : null}
    </div>
  )
}
