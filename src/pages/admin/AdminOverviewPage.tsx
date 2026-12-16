import { RefreshCw } from 'lucide-react'
import { apiUrl } from '@/api/client'
import type { HealthCheckResponse } from '@/api/types'
import { useApp } from '@/appContext'
import AsyncPanel from '@/components/AsyncPanel'
import JsonView from '@/components/JsonView'
import PageHeader from '@/components/PageHeader'
import { useFetch } from '@/hooks/useFetch'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import compat from '../../../compat.json'

const PINNED = (compat as { tabbyapi?: { commit?: string } }).tabbyapi?.commit ?? 'unknown'

export default function AdminOverviewPage() {
  const { permission } = useApp()
  const healthFetch = useFetch<HealthCheckResponse>('/health')
  const serviceInfo = useFetch<Record<string, unknown>>('/.well-known/serviceinfo')
  const health = healthFetch.data
  const refreshAll = () => {
    void healthFetch.refresh()
    void serviceInfo.refresh()
  }

  return (
    <div>
      <PageHeader
        title="Admin"
        description="Connection health and server info."
        actions={
          <Button variant="outline" onClick={refreshAll}>
            <RefreshCw /> Refresh
          </Button>
        }
      />
      <div className="flex flex-col gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Connection &amp; health</CardTitle>
          </CardHeader>
          <CardContent className="flex flex-col gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {health ? (
                <Badge variant={health.status === 'healthy' ? 'default' : 'destructive'}>{health.status}</Badge>
              ) : healthFetch.loading ? (
                <Badge variant="secondary">loading…</Badge>
              ) : (
                <Badge variant="destructive">unreachable</Badge>
              )}
              <Badge variant={permission === 'admin' ? 'default' : 'secondary'}>{permission ?? '…'}</Badge>
            </div>
            {healthFetch.error ? <p className="text-sm text-destructive">{healthFetch.error}</p> : null}
            {health && health.issues.length > 0 ? (
              <ul className="list-disc pl-5 text-sm">
                {health.issues.map((issue, i) => (
                  <li key={i}>{JSON.stringify(issue)}</li>
                ))}
              </ul>
            ) : null}
            <p className="text-sm">
              Pinned backend commit <code>{PINNED}</code> · running backend commit unknown (serviceinfo carries no commit)
            </p>
            <p className="text-sm">
              API reference:{' '}
              <a href="https://theroyallab.github.io/tabbyAPI/" target="_blank" rel="noreferrer">
                theroyallab.github.io/tabbyAPI
              </a>{' '}
              ·{' '}
              <a href={apiUrl('/openapi.json')} target="_blank" rel="noreferrer">
                /openapi.json
              </a>{' '}
              ·{' '}
              <a href={apiUrl('/redoc')} target="_blank" rel="noreferrer">
                /redoc
              </a>
            </p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle>Service info</CardTitle>
          </CardHeader>
          <CardContent>
            <AsyncPanel
              loading={serviceInfo.loading}
              error={serviceInfo.error}
              empty={serviceInfo.data === null ? true : undefined}
              onRetry={() => void serviceInfo.refresh()}
            >
              {serviceInfo.data ? <JsonView value={serviceInfo.data} /> : null}
            </AsyncPanel>
          </CardContent>
        </Card>
      </div>
    </div>
  )
}
