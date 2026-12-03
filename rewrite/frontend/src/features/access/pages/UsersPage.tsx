import { useAuthSession } from '@/features/auth'
import { UserListPanel } from '../components/UserListPanel'
import { useMyAccess } from '../hooks/use-my-access'
import { useUsersList } from '../hooks/use-users-list'

export function UsersPage() {
  const { user, refreshSession } = useAuthSession()
  const { status: accessStatus, hasPermission } = useMyAccess()
  const {
    status,
    users,
    pagination,
    requestId,
    errorCode,
    errorMessage,
    page,
    search,
    setPage,
    applySearch,
    resetSearch,
    retry,
  } = useUsersList(25, () => {
    void refreshSession()
  })

  const canCreateUser =
    accessStatus !== 'ready' || hasPermission('user', 'add')

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            ADMINISTRASI AKSES
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Manajemen Akun Operasional
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Kewenangan dan batas cakupan Putra/Putri serta asrama ditegakkan di
          server
        </p>
      </div>

      <UserListPanel
        status={status}
        users={users}
        pagination={pagination}
        requestId={requestId}
        errorCode={errorCode}
        errorMessage={errorMessage}
        page={page}
        search={search}
        canCreateUser={canCreateUser}
        currentUserId={user?.id ?? null}
        onPageChange={setPage}
        onApplySearch={applySearch}
        onResetSearch={resetSearch}
        onRetry={retry}
      />
    </div>
  )
}
