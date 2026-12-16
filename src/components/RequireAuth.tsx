import { useEffect, useState } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { isAuthenticated, subscribeSettings } from '@/settings'

export default function RequireAuth() {
  const location = useLocation()
  const [authed, setAuthed] = useState<boolean>(() => isAuthenticated())

  useEffect(() => subscribeSettings(() => setAuthed(isAuthenticated())), [])

  if (!authed) {
    return <Navigate to="/login" replace state={{ from: location.pathname + location.search }} />
  }
  return <Outlet />
}
