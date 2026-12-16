import { useCallback, useEffect, useState } from 'react'
import { apiJson, describeError } from '@/api/client'

export function useFetch<T>(path: string, enabled = true) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(enabled)
  const refresh = useCallback(async () => {
    if (!enabled) return
    setLoading(true)
    try {
      setData(await apiJson<T>(path))
      setError(null)
    } catch (e) {
      setError(describeError(e))
    } finally {
      setLoading(false)
    }
  }, [path, enabled])
  useEffect(() => {
    void refresh()
  }, [refresh])
  return { data, error, loading, refresh }
}
