import { useState } from 'react'
import { toast } from 'sonner'
import { RefreshCw } from 'lucide-react'
import { api, apiJson, describeError } from '@/api/client'
import type { LoraList } from '@/api/types'
import { useAdminGate } from '@/appContext'
import AsyncPanel from '@/components/AsyncPanel'
import PageHeader from '@/components/PageHeader'
import { useFetch } from '@/hooks/useFetch'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'

export default function LorasPage() {
  const { gate } = useAdminGate()
  const loras = useFetch<LoraList>('/v1/loras')
  const activeLoras = useFetch<LoraList>('/v1/lora')
  const [scaling, setScaling] = useState<Record<string, string>>({})

  const refreshAll = () => {
    void loras.refresh()
    void activeLoras.refresh()
  }

  const loadOne = async (name: string) => {
    const scale = Number(scaling[name] ?? '') || 1
    try {
      const r = await apiJson<{ success: string[]; failure: string[] }>('/v1/lora/load', {
        method: 'POST',
        body: { loras: [{ name, scaling: scale }], skip_queue: false },
      })
      if (r.failure.length) toast.error(`LoRA load failed: ${r.failure.join(', ')}`)
      else toast.success(`LoRA loaded: ${r.success.join(', ') || name}`)
      void activeLoras.refresh()
    } catch (e) {
      toast.error(describeError(e))
    }
  }

  const unloadAll = async () => {
    try {
      await api('/v1/lora/unload', { method: 'POST', body: {} })
      toast.success('All LoRAs unloaded')
      void activeLoras.refresh()
    } catch (e) {
      toast.error(describeError(e))
    }
  }

  const activeById = new Map((activeLoras.data?.data ?? []).map((l) => [l.id, l.scaling ?? 1]))

  return (
    <div>
      <PageHeader
        title="LoRA"
        description="Load adapters onto the loaded model."
        actions={
          <>
            <Button variant="outline" onClick={refreshAll}>
              <RefreshCw /> Refresh
            </Button>
            <Button variant="destructive" {...gate} onClick={() => void unloadAll()}>
              Unload all
            </Button>
          </>
        }
      />
      <AsyncPanel
        loading={loras.loading}
        error={loras.error}
        empty={loras.data && loras.data.data.length === 0 ? true : undefined}
        onRetry={() => void loras.refresh()}
      >
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Name</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Scaling</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {(loras.data?.data ?? []).map((l) => (
              <TableRow key={l.id}>
                <TableCell>{l.id}</TableCell>
                <TableCell>
                  {activeById.has(l.id) ? (
                    <Badge>
                      active · ×{activeById.get(l.id)}
                    </Badge>
                  ) : null}
                </TableCell>
                <TableCell>
                  <Input
                    type="number"
                    step="0.1"
                    className="w-28"
                    placeholder="1"
                    value={scaling[l.id] ?? ''}
                    onChange={(e) => setScaling((s) => ({ ...s, [l.id]: e.target.value }))}
                  />
                </TableCell>
                <TableCell>
                  <Button {...gate} size="sm" onClick={() => void loadOne(l.id)}>
                    Load
                  </Button>
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </AsyncPanel>
    </div>
  )
}
