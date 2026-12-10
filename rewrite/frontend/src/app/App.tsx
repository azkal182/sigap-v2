import { lazy, Suspense, useEffect } from 'react'
import {
  BrowserRouter,
  MemoryRouter,
  Navigate,
  Route,
  Routes,
  useLocation,
} from 'react-router'
import { Toaster } from '@/components/ui/sonner'
import { AppThemeProvider } from '@/lib/theme'
import { MyAccessProvider } from '@/features/access'
import {
  AccountSecurityPage,
  AuthSessionProvider,
  DashboardPage,
  GuestRoute,
  LoginPage,
  ProtectedRoute,
} from '@/features/auth'
import { AppShell } from './AppShell'
import { resolveDocumentTitle } from './route-titles'

const DormitoriesPage = lazy(() =>
  import('@/features/academic/pages/DormitoriesPage').then((m) => ({
    default: m.DormitoriesPage,
  })),
)
const DormitoryDetailPage = lazy(() =>
  import('@/features/academic/pages/DormitoryDetailPage').then((m) => ({
    default: m.DormitoryDetailPage,
  })),
)
const EnrollmentsPage = lazy(() =>
  import('@/features/academic/pages/EnrollmentsPage').then((m) => ({
    default: m.EnrollmentsPage,
  })),
)
const SksReconciliationPage = lazy(() =>
  import('@/features/academic/pages/SksReconciliationPage').then((m) => ({
    default: m.SksReconciliationPage,
  })),
)

const CreateRolePage = lazy(() =>
  import('@/features/access/pages/CreateRolePage').then((m) => ({
    default: m.CreateRolePage,
  })),
)
const CreateUserPage = lazy(() =>
  import('@/features/access/pages/CreateUserPage').then((m) => ({
    default: m.CreateUserPage,
  })),
)
const RoleDetailPage = lazy(() =>
  import('@/features/access/pages/RoleDetailPage').then((m) => ({
    default: m.RoleDetailPage,
  })),
)
const RolesPage = lazy(() =>
  import('@/features/access/pages/RolesPage').then((m) => ({
    default: m.RolesPage,
  })),
)
const UserDetailPage = lazy(() =>
  import('@/features/access/pages/UserDetailPage').then((m) => ({
    default: m.UserDetailPage,
  })),
)
const UsersPage = lazy(() =>
  import('@/features/access/pages/UsersPage').then((m) => ({
    default: m.UsersPage,
  })),
)

const AttendanceCorrectionsPage = lazy(() =>
  import('@/features/attendance/pages/AttendanceCorrectionsPage').then((m) => ({
    default: m.AttendanceCorrectionsPage,
  })),
)
const AttendanceEntryPage = lazy(() =>
  import('@/features/attendance/pages/AttendanceEntryPage').then((m) => ({
    default: m.AttendanceEntryPage,
  })),
)
const AttendanceMonitorPage = lazy(() =>
  import('@/features/attendance/pages/AttendanceMonitorPage').then((m) => ({
    default: m.AttendanceMonitorPage,
  })),
)
const AttendanceTakePage = lazy(() =>
  import('@/features/attendance/pages/AttendanceTakePage').then((m) => ({
    default: m.AttendanceTakePage,
  })),
)
const TeacherAttendancePage = lazy(() =>
  import('@/features/attendance/pages/TeacherAttendancePage').then((m) => ({
    default: m.TeacherAttendancePage,
  })),
)

const AuditEventDetailPage = lazy(() =>
  import('@/features/audit/pages/AuditEventDetailPage').then((m) => ({
    default: m.AuditEventDetailPage,
  })),
)
const AuditEventsPage = lazy(() =>
  import('@/features/audit/pages/AuditEventsPage').then((m) => ({
    default: m.AuditEventsPage,
  })),
)
const ExamsPage = lazy(() =>
  import('@/features/exams/pages/ExamsPage').then((m) => ({
    default: m.ExamsPage,
  })),
)
const HealthVisitsPage = lazy(() =>
  import('@/features/health/pages/HealthVisitsPage').then((m) => ({
    default: m.HealthVisitsPage,
  })),
)
const IntegrationsPage = lazy(() =>
  import('@/features/integrations/pages/IntegrationsPage').then((m) => ({
    default: m.IntegrationsPage,
  })),
)
const LeadershipPage = lazy(() =>
  import('@/features/leadership/pages/LeadershipPage').then((m) => ({
    default: m.LeadershipPage,
  })),
)
const AcademicReportsPage = lazy(() =>
  import('@/features/reports/pages/AcademicReportsPage').then((m) => ({
    default: m.AcademicReportsPage,
  })),
)
const PublicSurveyPage = lazy(() =>
  import('@/features/surveys/pages/PublicSurveyPage').then((m) => ({
    default: m.PublicSurveyPage,
  })),
)
const SurveysAdminPage = lazy(() =>
  import('@/features/surveys/pages/SurveysAdminPage').then((m) => ({
    default: m.SurveysAdminPage,
  })),
)
const SecurityGatePage = lazy(() =>
  import('@/features/security/pages/SecurityGatePage').then((m) => ({
    default: m.SecurityGatePage,
  })),
)
const ShadowEventDetailPage = lazy(() =>
  import('@/features/shadow/pages/ShadowEventDetailPage').then((m) => ({
    default: m.ShadowEventDetailPage,
  })),
)
const ShadowMonitoringPage = lazy(() =>
  import('@/features/shadow/pages/ShadowMonitoringPage').then((m) => ({
    default: m.ShadowMonitoringPage,
  })),
)
const CreateStudentPage = lazy(() =>
  import('@/features/students/pages/CreateStudentPage').then((m) => ({
    default: m.CreateStudentPage,
  })),
)
const StudentDetailPage = lazy(() =>
  import('@/features/students/pages/StudentDetailPage').then((m) => ({
    default: m.StudentDetailPage,
  })),
)
const StudentsPage = lazy(() =>
  import('@/features/students/pages/StudentsPage').then((m) => ({
    default: m.StudentsPage,
  })),
)
const ScheduleReconciliationPage = lazy(() =>
  import('@/features/teaching/pages/ScheduleReconciliationPage').then((m) => ({
    default: m.ScheduleReconciliationPage,
  })),
)
const ScheduleSlotsPage = lazy(() =>
  import('@/features/teaching/pages/ScheduleSlotsPage').then((m) => ({
    default: m.ScheduleSlotsPage,
  })),
)
const SchedulesPage = lazy(() =>
  import('@/features/teaching/pages/SchedulesPage').then((m) => ({
    default: m.SchedulesPage,
  })),
)
const TeacherDetailPage = lazy(() =>
  import('@/features/teaching/pages/TeacherDetailPage').then((m) => ({
    default: m.TeacherDetailPage,
  })),
)
const TeachersPage = lazy(() =>
  import('@/features/teaching/pages/TeachersPage').then((m) => ({
    default: m.TeachersPage,
  })),
)

function RouteFallback() {
  return (
    <div className="p-6 text-sm text-muted-foreground">Memuat halaman...</div>
  )
}

export function DocumentTitleSync() {
  const { pathname } = useLocation()
  useEffect(() => {
    document.title = resolveDocumentTitle(pathname)
  }, [pathname])
  return null
}

function AppRoutes() {
  return (
    <>
      <DocumentTitleSync />
      <Routes>
      <Route element={<GuestRoute />}>
        <Route path="/login" element={<LoginPage />} />
      </Route>
      <Route
        path="/survey"
        element={
          <Suspense fallback={<RouteFallback />}>
            <PublicSurveyPage />
          </Suspense>
        }
      />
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
          <Route path="teaching/teachers" element={<TeachersPage />} />
          <Route path="teaching/teachers/:id" element={<TeacherDetailPage />} />
          <Route path="teaching/slots" element={<ScheduleSlotsPage />} />
          <Route path="teaching/schedules" element={<SchedulesPage />} />
          <Route
            path="teaching/schedules/reconciliation"
            element={<ScheduleReconciliationPage />}
          />
          <Route path="attendance" element={<AttendanceEntryPage />} />
          <Route
            path="attendance/take/:scheduleId"
            element={<AttendanceTakePage />}
          />
          <Route
            path="attendance/corrections"
            element={<AttendanceCorrectionsPage />}
          />
          <Route
            path="attendance/monitor"
            element={<AttendanceMonitorPage />}
          />
          <Route
            path="attendance/teachers"
            element={<TeacherAttendancePage />}
          />
          <Route
            path="security/gate-passes"
            element={<SecurityGatePage />}
          />
          <Route path="health/visits" element={<HealthVisitsPage />} />
          <Route path="exams" element={<ExamsPage />} />
          <Route path="reports" element={<AcademicReportsPage />} />
          <Route path="leadership" element={<LeadershipPage />} />
          <Route path="admin/surveys" element={<SurveysAdminPage />} />
          <Route path="admin/integrations" element={<IntegrationsPage />} />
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
          <Route path="admin/shadow" element={<ShadowMonitoringPage />} />
          <Route
            path="admin/shadow/events/:id"
            element={<ShadowEventDetailPage />}
          />
          <Route path="account/security" element={<AccountSecurityPage />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </>
  )
}

export function App({ initialEntries }: { initialEntries?: string[] }) {
  const content = (
    <AppThemeProvider>
      <AuthSessionProvider>
        <MyAccessProvider>
          <AppRoutes />
          <Toaster />
        </MyAccessProvider>
      </AuthSessionProvider>
    </AppThemeProvider>
  )

  if (initialEntries) {
    return (
      <MemoryRouter initialEntries={initialEntries}>{content}</MemoryRouter>
    )
  }

  return <BrowserRouter>{content}</BrowserRouter>
}
