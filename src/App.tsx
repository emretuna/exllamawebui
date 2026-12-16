import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import Shell from '@/components/Shell'
import RequireAuth from '@/components/RequireAuth'
import LoginPage from '@/pages/LoginPage'
import { Spinner } from '@/components/ui/spinner'

const ChatPage = lazy(() => import('@/pages/ChatPage'))
const NotebookPage = lazy(() => import('@/pages/NotebookPage'))
const StatusPage = lazy(() => import('@/pages/StatusPage'))
const AdminOverviewPage = lazy(() => import('@/pages/admin/AdminOverviewPage'))
const LorasPage = lazy(() => import('@/pages/admin/LorasPage'))
const TemplatesPage = lazy(() => import('@/pages/admin/TemplatesPage'))
const TokensPage = lazy(() => import('@/pages/admin/TokensPage'))
const EmbeddingsPage = lazy(() => import('@/pages/admin/EmbeddingsPage'))
const DecisionsPage = lazy(() => import('@/pages/admin/DecisionsPage'))
const SystemOnePage = lazy(() => import('@/pages/admin/SystemOnePage'))
const MetricsPage = lazy(() => import('@/pages/admin/MetricsPage'))
const KoboldPage = lazy(() => import('@/pages/admin/KoboldPage'))

function PageFallback() {
  return (
    <div className="flex min-h-40 items-center justify-center">
      <Spinner />
    </div>
  )
}

export default function App() {
  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded-md focus:bg-background focus:px-3 focus:py-2 focus:text-sm focus:shadow"
      >
        Skip to content
      </a>
      <Suspense fallback={<PageFallback />}>
        <Routes>
          <Route element={<RequireAuth />}>
            <Route element={<Shell />}>
              <Route index element={<ChatPage />} />
              <Route path="notebook" element={<NotebookPage />} />
              <Route path="status" element={<StatusPage />} />
              <Route path="admin" element={<AdminOverviewPage />} />
              <Route path="admin/loras" element={<LorasPage />} />
              <Route path="admin/templates" element={<TemplatesPage />} />
              <Route path="admin/tokens" element={<TokensPage />} />
              <Route path="admin/embeddings" element={<EmbeddingsPage />} />
              <Route path="admin/download" element={<Navigate to="/status?tab=models" replace />} />
              <Route path="admin/decisions" element={<DecisionsPage />} />
              <Route path="admin/systemone" element={<SystemOnePage />} />
              <Route path="admin/metrics" element={<MetricsPage />} />
              <Route path="admin/kobold" element={<KoboldPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Route>
          <Route path="login" element={<LoginPage />} />
        </Routes>
      </Suspense>
    </>
  )
}
