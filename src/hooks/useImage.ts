import { useEffect, useState } from 'react'
import { getImage } from '@/lib/imageStore'

const cache = new Map<string, string>()

export function useImage(id?: string): string | undefined {
  const [url, setUrl] = useState<string | undefined>(() => (id ? cache.get(id) : undefined))
  useEffect(() => {
    if (!id) {
      setUrl(undefined)
      return
    }
    const cached = cache.get(id)
    if (cached) {
      setUrl(cached)
      return
    }
    let cancelled = false
    void getImage(id)
      .then((dataUrl) => {
        if (cancelled || !dataUrl) return
        cache.set(id, dataUrl)
        setUrl(dataUrl)
      })
      .catch(() => {
        // Image missing / IDB unavailable: render nothing.
      })
    return () => {
      cancelled = true
    }
  }, [id])
  return url
}
