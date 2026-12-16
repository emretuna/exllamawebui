import type { StatusJob, StatusResponse } from '@/api/types'
import Sparkline from '@/components/Sparkline'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

interface Props {
  status: StatusResponse
  series: { gen: number[]; pre: number[] }
  canInspect: boolean
  isAdmin: boolean
  onInspect: (job: StatusJob) => void
  onCancel: (job: StatusJob) => void
}

export default function LiveStatus({ status, series, canInspect, isAdmin, onInspect, onCancel }: Props) {
  const counters: { label: string; value: string }[] = [
    { label: 'Completed', value: String(status.completed) },
    { label: 'Generated tokens', value: String(status.generated_tokens) },
    { label: 'Prefilled tokens', value: String(status.prefilled_tokens) },
    { label: 'Generated seconds', value: status.generated_seconds.toFixed(1) },
  ]
  const cacheEntries = status.cache ? Object.entries(status.cache) : []
  const lastGen = series.gen.length ? series.gen[series.gen.length - 1].toFixed(1) : '0.0'
  const lastPre = series.pre.length ? series.pre[series.pre.length - 1].toFixed(1) : '0.0'

  return (
    <div className="flex flex-col gap-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {counters.map((c) => (
          <Card key={c.label}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm font-medium text-muted-foreground">{c.label}</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="text-2xl font-semibold tabular-nums">{c.value}</div>
            </CardContent>
          </Card>
        ))}
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Throughput</CardTitle>
        </CardHeader>
        <CardContent>
          <Sparkline series={series} />
          <p className="mt-2 text-sm text-muted-foreground">
            <span className="text-[var(--c1)]">Generation</span> {lastGen} tok/s · <span className="text-[var(--c2)]">Prefill</span> {lastPre} tok/s
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Cache</CardTitle>
        </CardHeader>
        <CardContent>
          {cacheEntries.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No cache info</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Key</TableHead>
                  <TableHead>Value</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {cacheEntries.map(([k, v]) => (
                  <TableRow key={k}>
                    <TableCell>{k}</TableCell>
                    <TableCell className="whitespace-pre-wrap">{JSON.stringify(v)}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
          {status.backend != null ? <p className="mt-3 text-sm break-all text-muted-foreground">Backend: {JSON.stringify(status.backend)}</p> : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Jobs in progress</CardTitle>
        </CardHeader>
        <CardContent>
          {status.jobs.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No jobs running</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Label</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead>Gen tokens</TableHead>
                  <TableHead>tok/s</TableHead>
                  <TableHead>Duration</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {status.jobs.map((j) => (
                  <TableRow key={j.request_id}>
                    <TableCell>{j.label}</TableCell>
                    <TableCell>{j.stage}</TableCell>
                    <TableCell>{j.gen_tokens}</TableCell>
                    <TableCell>{j.tokens_per_second?.toFixed(1) ?? '—'}</TableCell>
                    <TableCell>{j.duration.toFixed(1)}s</TableCell>
                    <TableCell>
                      <div className="flex gap-2">
                        {canInspect ? (
                          <Button variant="outline" size="sm" onClick={() => onInspect(j)}>
                            Inspect
                          </Button>
                        ) : null}
                        {isAdmin && j.can_cancel ? (
                          <Button variant="destructive" size="sm" onClick={() => onCancel(j)}>
                            Cancel
                          </Button>
                        ) : null}
                      </div>
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent</CardTitle>
        </CardHeader>
        <CardContent>
          {status.recent.length === 0 ? (
            <Empty>
              <EmptyHeader>
                <EmptyTitle>No recent jobs</EmptyTitle>
              </EmptyHeader>
            </Empty>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Label</TableHead>
                  <TableHead>Stage</TableHead>
                  <TableHead>Gen</TableHead>
                  <TableHead>Finish</TableHead>
                  <TableHead>Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {status.recent.map((j) => (
                  <TableRow key={j.request_id}>
                    <TableCell>{j.label}</TableCell>
                    <TableCell>{j.stage}</TableCell>
                    <TableCell>{j.gen_tokens}</TableCell>
                    <TableCell>{j.finish_reason ?? ''}</TableCell>
                    <TableCell>
                      {canInspect ? (
                        <Button variant="outline" size="sm" onClick={() => onInspect(j)}>
                          Inspect
                        </Button>
                      ) : null}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
