import { ServiceStatusCard } from '@/features/system'
import { SessionWorkspace } from '../components/SessionWorkspace'
import { useAuthSession } from '../hooks/use-auth-session'

export function DashboardPage({
  defaultShowPasswordForm = false,
}: {
  defaultShowPasswordForm?: boolean
}) {
  const {
    user,
    requestId,
    logoutError,
    isSubmittingLogout,
    isSubmittingPassword,
    logout,
    changePassword,
  } = useAuthSession()

  if (!user) {
    return null
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            RUANG KERJA OPERASIONAL
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Ringkasan Sesi & Keamanan Akun
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Selamat bertugas, <span className="font-medium text-foreground">{user.name}</span>
        </p>
      </div>

      <SessionWorkspace
        key={defaultShowPasswordForm ? 'security' : 'overview'}
        user={user}
        sessionRequestId={requestId}
        logoutError={logoutError}
        isSubmittingLogout={isSubmittingLogout}
        isSubmittingPassword={isSubmittingPassword}
        onLogout={logout}
        onChangePassword={changePassword}
        defaultShowPasswordForm={defaultShowPasswordForm}
      />

      <ServiceStatusCard />
    </div>
  )
}
