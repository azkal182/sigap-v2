import { ArrowLeftRight, ShieldAlert } from 'lucide-react'
import { Link } from 'react-router'
import { buttonVariants } from '@/components/ui/button'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import { DormitoryListPanel } from '../components/DormitoryListPanel'
import { useDormitoriesList } from '../hooks/use-dormitories-list'

export function DormitoriesPage() {
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const list = useDormitoriesList(25, () => {
    void refreshSession()
  })

  const canCreateDormitory =
    access.status === 'ready' &&
    access.hasPermission('dormitory', 'edit') &&
    access.allDormitories &&
    access.groupScopes.length > 0

  const canViewReconciliation =
    access.status === 'ready' &&
    access.hasPermission('dormitory', 'view') &&
    access.allDormitories &&
    access.groupScopes.includes('PUTRA') &&
    access.groupScopes.includes('PUTRI')

  const canManageEnrollments =
    access.status === 'ready' &&
    access.hasPermission('student', 'view') &&
    access.hasPermission('student', 'edit')

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            STRUKTUR AKADEMIK
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Asrama, Fan, Kelas &amp; SKS
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Kelola asrama, fan kurikulum, kelas aktif, mata pelajaran, dan versi
            SKS dalam cakupan Anda
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canManageEnrollments && (
            <Link
              to="/academic/enrollments"
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              <ArrowLeftRight aria-hidden="true" size={14} />
              Perpindahan &amp; Kenaikan
            </Link>
          )}
          {canViewReconciliation && (
            <Link
              to="/academic/sks-reconciliation"
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              <ShieldAlert aria-hidden="true" size={14} />
              Rekonsiliasi SKS
            </Link>
          )}
        </div>
      </div>

      <DormitoryListPanel
        status={list.status}
        dormitories={list.dormitories}
        pagination={list.pagination}
        requestId={list.requestId}
        errorCode={list.errorCode}
        errorMessage={list.errorMessage}
        page={list.page}
        search={list.search}
        canCreateDormitory={canCreateDormitory}
        availableCreateGroups={access.groupScopes}
        onPageChange={list.setPage}
        onApplySearch={list.applySearch}
        onResetSearch={list.resetSearch}
        onRetry={list.retry}
        onCreated={async () => {
          await Promise.all([list.retry(), access.refreshAccess()])
        }}
        onUnauthenticated={() => {
          void refreshSession()
        }}
      />
    </div>
  )
}
