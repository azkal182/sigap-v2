export { GuestRoute, ProtectedRoute } from './components/AuthBoundary'
export { AuthSessionProvider } from './components/AuthSessionProvider'
export { LoginForm } from './components/LoginForm'
export { SessionWorkspace } from './components/SessionWorkspace'
export { AccountSecurityPage } from './pages/AccountSecurityPage'
export { DashboardPage } from './pages/DashboardPage'
export { LoginPage } from './pages/LoginPage'
export {
  useAuthSession,
  useAuthSessionController,
} from './hooks/use-auth-session'
export type {
  ActionFeedback,
  AuthStatus,
  UseAuthSessionResult,
} from './hooks/use-auth-session'
export type {
  AuthRole,
  AuthUser,
  ChangePasswordData,
  ChangePasswordRequest,
  LoginRequest,
  LogoutData,
  SessionData,
} from './api/auth'
export {
  byteLength,
  changePasswordSchema,
  loginSchema,
} from './schemas/auth-validation'
