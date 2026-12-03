import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import { SksReconciliationPanel } from '../components/SksReconciliationPanel'
import { useSksReconciliation } from '../hooks/use-sks-reconciliation'

export function SksReconciliationPage() {
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const deniedByAccess =
    access.status === 'ready' &&
    (!access.hasPermission('dormitory', 'view') ||
      !access.allDormitories ||
      !access.groupScopes.includes('PUTRA') ||
      !access.groupScopes.includes('PUTRI'))

  const shouldLoad = access.status !== 'loading' && !deniedByAccess

  const list = useSksReconciliation(shouldLoad, 25, () => {
    void refreshSession()
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            STRUKTUR AKADEMIK
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Rekonsiliasi SKS Legacy
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Khusus akun dengan izin dormitory:view, mode Semua Asrama, dan kedua
          kelompok Putra &amp; Putri
        </p>
      </div>

      <SksReconciliationPanel
        status={deniedByAccess ? 'forbidden' : list.status}
        items={list.items}
        pagination={list.pagination}
        requestId={list.requestId}
        errorCode={deniedByAccess ? 'FORBIDDEN' : list.errorCode}
        errorMessage={
          deniedByAccess
            ? 'Akun Anda tidak memenuhi syarat akses rekonsiliasi SKS (memerlukan dormitory:view, mode Semua Asrama, dan kedua kelompok Putra & Putri).'
            : list.errorMessage
        }
        page={list.page}
        search={list.search}
        onPageChange={list.setPage}
        onApplySearch={list.applySearch}
        onResetSearch={list.resetSearch}
        onRetry={list.retry}
      />
    </div>
  )
}
