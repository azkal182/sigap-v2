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
import {
  AttendanceCorrectionsPage,
  AttendanceEntryPage,
  AttendanceMonitorPage,
  AttendanceTakePage,
  TeacherAttendancePage,
} from '@/features/attendance'
import { AuditEventDetailPage, AuditEventsPage } from '@/features/audit'
import { ExamsPage } from '@/features/exams'
import { HealthVisitsPage } from '@/features/health'
import { IntegrationsPage } from '@/features/integrations'
import { LeadershipPage } from '@/features/leadership'
import { AcademicReportsPage } from '@/features/reports'
import { PublicSurveyPage, SurveysAdminPage } from '@/features/surveys'
import { SecurityGatePage } from '@/features/security'
import {
  ShadowEventDetailPage,
  ShadowMonitoringPage,
} from '@/features/shadow'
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
import {
  ScheduleReconciliationPage,
  ScheduleSlotsPage,
  SchedulesPage,
  TeacherDetailPage,
  TeachersPage,
} from '@/features/teaching'
import { AppShell } from './AppShell'

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<GuestRoute />}>
        <Route path="/login" element={<LoginPage />} />
      </Route>
      <Route path="/survey" element={<PublicSurveyPage />} />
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
