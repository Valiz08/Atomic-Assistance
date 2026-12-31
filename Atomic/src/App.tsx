import { Navigate, Route, Routes } from 'react-router-dom'
import { lazy, Suspense } from 'react'
import Landing from './pages/landing.tsx'
const Login = lazy(() => import('./pages/login/login.tsx'))
const Dashboard = lazy(() => import('./pages/dashboard/dashboard.tsx'))
import ProtectedRoute from './components/protectedRoute.tsx'
import { AuthProvider } from './hooks/useAuth.tsx'
const Settings = lazy(() => import('./pages/settings/settings.tsx'))
const Chat = lazy(() => import('./pages/chat/chat.tsx'))
const CalendarPage = lazy(() => import('./pages/calendar/Calendar.tsx'))
const AdminPage = lazy(() => import('./pages/admin/admin.tsx'))
const Notifications = lazy(() => import('./pages/notifications/notifications.tsx'))
import Seo from './components/seo'

const App = () => {
  return (
    <AuthProvider>
        <Seo />
        <Suspense fallback={<p role="status">Cargando…</p>}>
        <Routes>
          <Route path="/" element={<Landing />} />
          <Route path="/login" element={<Login />} />
          <Route path="/notifications" element={<ProtectedRoute><Notifications /></ProtectedRoute>} />
          <Route
            path="/dashboard"
            element={
              <ProtectedRoute>
                <Dashboard />
              </ProtectedRoute>
            }
          />
          <Route
            path="/settings"
            element={
              <ProtectedRoute>
                <Settings />
              </ProtectedRoute>
            }
          />
          <Route
            path="/chat"
            element={
              <ProtectedRoute>
                <Chat />
              </ProtectedRoute>
            }
          />
          <Route
            path="/calendar"
            element={
              <ProtectedRoute>
                <CalendarPage />
              </ProtectedRoute>
            }
          />
          <Route
            path="/admin"
            element={
              <ProtectedRoute>
                <AdminPage />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </AuthProvider>
  )
}

export default App
