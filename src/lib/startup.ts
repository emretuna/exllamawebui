import { apiJson } from '@/api/client'
import type { ModelStartupResponse } from '@/api/types'
import { loadStarred, startupStarred } from '@/lib/starred'

let pending: Promise<string | null> | null = null

/**
 * Read the startup model (config.yml model.model_name). When none is set and
 * this browser has a starred model (from before startup sync existed), seed
 * it from the latest star. Concurrent callers share one request.
 */
export function syncStartupModel(): Promise<string | null> {
  if (!pending) {
    pending = (async () => {
      const current = await apiJson<ModelStartupResponse>('/v1/model/startup')
      if (current.model_name) return current.model_name
      const target = startupStarred(loadStarred())
      if (!target) return null
      const saved = await apiJson<ModelStartupResponse>('/v1/model/startup', {
        method: 'POST',
        body: { model_name: target },
      })
      return saved.model_name
    })().finally(() => {
      pending = null
    })
  }
  return pending
}
