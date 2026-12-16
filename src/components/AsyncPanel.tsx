import type { ReactNode } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Empty, EmptyHeader, EmptyTitle } from '@/components/ui/empty'
import { Skeleton } from '@/components/ui/skeleton'

export default function AsyncPanel({
  loading,
  error,
  empty,
  onRetry,
  children,
}: {
  loading: boolean
  error: string | null
  empty?: ReactNode | boolean
  onRetry: () => void
  children: ReactNode
}) {
  if (loading) {
    return (
      <div className="flex flex-col gap-2" aria-busy="true">
        <Skeleton className="h-8 w-full" />
        <Skeleton className="h-8 w-3/4" />
        <Skeleton className="h-8 w-1/2" />
      </div>
    )
  }
  if (error) {
    return (
      <Alert variant="destructive">
        <AlertTitle>Failed to load</AlertTitle>
        <AlertDescription className="whitespace-pre-wrap">{error}</AlertDescription>
        <Button variant="outline" size="sm" className="mt-2" onClick={onRetry}>
          Retry
        </Button>
      </Alert>
    )
  }
  if (empty === true) {
    return (
      <Empty>
        <EmptyHeader>
          <EmptyTitle>No data</EmptyTitle>
        </EmptyHeader>
      </Empty>
    )
  }
  if (empty !== undefined && empty !== false) return <>{empty}</>
  return <>{children}</>
}
