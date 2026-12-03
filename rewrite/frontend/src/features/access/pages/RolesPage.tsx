import { useLocation } from 'react-router'
import { useAuthSession } from '@/features/auth'
import type { MutationFeedback } from '../components/AccessFeedbackAlert'
import { RoleListPanel } from '../components/RoleListPanel'
import { useAdminCatalog } from '../hooks/use-admin-catalog'
import { useMyAccess } from '../hooks/use-my-access'

interface RouteLocationState {
  banner?: MutationFeedback
}

export function RolesPage() {
  const location = useLocation()
  const locationState = location.state as RouteLocationState | null
  const { user, refreshSession } = useAuthSession()
  const { status: accessStatus, hasPermission } = useMyAccess()
  const catalog = useAdminCatalog(
    {
      includeRoles: true,
      includePermissions: false,
      includeDormitories: false,
    },
    () => {
      void refreshSession()
    },
  )

  const canCreateRole =
    accessStatus !== 'ready' || hasPermission('role', 'add')

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            ADMINISTRASI AKSES
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Manajemen Role &amp; Permission
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Role hanya mengatur permission; cakupan kelompok dan asrama diatur pada
          akun
        </p>
      </div>

      <RoleListPanel
        status={catalog.status}
        roles={catalog.roles}
        requestId={catalog.requestId}
        errorCode={catalog.errorCode}
        errorMessage={catalog.errorMessage}
        currentUserRoleId={user?.role?.id ?? null}
        canCreateRole={canCreateRole}
        banner={locationState?.banner ?? null}
        onRetry={catalog.retry}
      />
    </div>
  )
}
