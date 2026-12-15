import { Navigate, Route, Routes } from 'react-router-dom'
import Shell from './components/Shell'
import ChatPage from './pages/ChatPage'
import NotebookPage from './pages/NotebookPage'
import StatusPage from './pages/StatusPage'
import AdminPage from './pages/AdminPage'

export default function App() {
  return (
    <Routes>
      <Route element={<Shell />}>
        <Route index element={<ChatPage />} />
        <Route path="notebook" element={<NotebookPage />} />
        <Route path="status" element={<StatusPage />} />
        <Route path="admin" element={<AdminPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  )
}
