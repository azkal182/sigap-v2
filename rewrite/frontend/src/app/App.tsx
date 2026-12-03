import {
  BrowserRouter,
  MemoryRouter,
  Navigate,
  Route,
  Routes,
} from 'react-router'
import {
  DormitoriesPage,
  DormitoryDetailPage,
  EnrollmentsPage,
  SksReconciliationPage,
} from '@/features/academic'
import {
  CreateRolePage,
  CreateUserPage,
  MyAccessProvider,
  RoleDetailPage,
  RolesPage,
  UserDetailPage,
  UsersPage,
} from '@/features/access'
import { AuditEventDetailPage, AuditEventsPage } from '@/features/audit'
import {
  AuthSessionProvider,
  DashboardPage,
  GuestRoute,
  LoginPage,
  ProtectedRoute,
} from '@/features/auth'
import {
  CreateStudentPage,
  StudentDetailPage,
  StudentsPage,
} from '@/features/students'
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
          <Route path="students/new" element={<CreateStudentPage />} />
          <Route path="students/:id" element={<StudentDetailPage />} />
          <Route path="academic/dormitories" element={<DormitoriesPage />} />
          <Route
            path="academic/dormitories/:id"
            element={<DormitoryDetailPage />}
          />
          <Route
            path="academic/sks-reconciliation"
            element={<SksReconciliationPage />}
          />
          <Route path="academic/enrollments" element={<EnrollmentsPage />} />
          <Route path="admin/users" element={<UsersPage />} />
          <Route path="admin/users/new" element={<CreateUserPage />} />
          <Route path="admin/users/:id" element={<UserDetailPage />} />
          <Route path="admin/roles" element={<RolesPage />} />
          <Route path="admin/roles/new" element={<CreateRolePage />} />
          <Route path="admin/roles/:id" element={<RoleDetailPage />} />
          <Route path="admin/audit-events" element={<AuditEventsPage />} />
          <Route
            path="admin/audit-events/:id"
            element={<AuditEventDetailPage />}
          />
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
      <MyAccessProvider>
        <AppRoutes />
      </MyAccessProvider>
    </AuthSessionProvider>
  )

  if (initialEntries) {
    return (
      <MemoryRouter initialEntries={initialEntries}>{content}</MemoryRouter>
    )
  }

  return <BrowserRouter>{content}</BrowserRouter>
}
