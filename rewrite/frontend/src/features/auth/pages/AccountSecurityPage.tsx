import { PageHeader } from '@/components/shared'
import { SessionWorkspace } from '../components/SessionWorkspace'
import { useAuthSession } from '../hooks/use-auth-session'

export function AccountSecurityPage() {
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
      <PageHeader
        eyebrow="AKUN SAYA"
        title="Keamanan & Password"
        description="Kelola kata sandi dan sesi aktif akun operasional Anda."
        backTo="/"
        backLabel="Kembali ke Beranda"
      />

      <SessionWorkspace
        key="security"
        user={user}
        sessionRequestId={requestId}
        logoutError={logoutError}
        isSubmittingLogout={isSubmittingLogout}
        isSubmittingPassword={isSubmittingPassword}
        onLogout={logout}
        onChangePassword={changePassword}
        defaultShowPasswordForm
      />
    </div>
  )
}
