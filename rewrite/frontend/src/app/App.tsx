import {
  BrowserRouter,
  MemoryRouter,
  Navigate,
  Route,
  Routes,
} from 'react-router'
import {
  AuthSessionProvider,
  DashboardPage,
  GuestRoute,
  LoginPage,
  ProtectedRoute,
} from '@/features/auth'
import { StudentDetailPage, StudentsPage } from '@/features/students'
import { AppShell } from './AppShell'

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<GuestRoute />}>
        <Route path="/login" element={<LoginPage />} />
      </Route>
      <Route element={<ProtectedRoute />}>
        <Route element={<AppShell />}>
          <Route index element={<DashboardPage />} />
          <Route path="students" element={<StudentsPage />} />
          <Route path="students/:id" element={<StudentDetailPage />} />
          <Route
            path="account/security"
            element={<DashboardPage defaultShowPasswordForm />}
          />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  )
}

export function App({ initialEntries }: { initialEntries?: string[] }) {
  const content = (
    <AuthSessionProvider>
      <AppRoutes />
    </AuthSessionProvider>
  )

  if (initialEntries) {
    return (
      <MemoryRouter initialEntries={initialEntries}>{content}</MemoryRouter>
    )
  }

  return <BrowserRouter>{content}</BrowserRouter>
}
