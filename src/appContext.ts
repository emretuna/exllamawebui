import { createContext, useContext } from 'react'
import type { HealthCheckResponse } from './api/types'

export interface AppState {
  permission: string | null
  isAdmin: boolean
  modelName: string | null
  health: HealthCheckResponse | null
  connError: string | null
  refresh: () => Promise<{ permission: string | null; error: string | null }>
  refreshModel: () => void
}

const noopRefresh = async () => ({ permission: null, error: null })

export const AppCtx = createContext<AppState>({
  permission: null, isAdmin: false, modelName: null, health: null, connError: null,
  refresh: noopRefresh, refreshModel: () => {},
})

export function useApp(): AppState {
  return useContext(AppCtx)
}

export const ADMIN_HINT = 'Admin key required'

export function useAdminGate(): { isAdmin: boolean; gate: { disabled: boolean; title: string | undefined } } {
  const { isAdmin } = useApp()
  return { isAdmin, gate: { disabled: !isAdmin, title: isAdmin ? undefined : 'Admin key required' } }
}
