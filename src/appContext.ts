import { createContext, useContext } from 'react'
import type { HealthCheckResponse } from './api/types'

export interface AppState {
  permission: string | null
  isAdmin: boolean
  modelName: string | null
  health: HealthCheckResponse | null
  connError: string | null
  refresh: () => void
  refreshModel: () => void
}

export const AppCtx = createContext<AppState>({
  permission: null, isAdmin: false, modelName: null, health: null, connError: null,
  refresh: () => {}, refreshModel: () => {},
})

export function useApp(): AppState {
  return useContext(AppCtx)
}

export const ADMIN_HINT = 'Admin key required'
