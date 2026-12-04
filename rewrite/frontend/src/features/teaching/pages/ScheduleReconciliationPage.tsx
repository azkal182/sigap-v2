import { ArrowLeft, CalendarDays, ShieldAlert } from 'lucide-react'
import { Link } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { buttonVariants } from '@/components/ui/button'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import { ScheduleReconciliationPanel } from '../components/ScheduleReconciliationPanel'
import { useScheduleReconciliation } from '../hooks/use-schedule-reconciliation'

export function ScheduleReconciliationPage() {
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const hasFullReconciliationAccess =
    access.status === 'error' ||
    (access.status === 'ready' &&
      access.hasPermission('dormitory.schedule', 'view') &&
      access.allDormitories &&
      access.groupScopes.includes('PUTRA') &&
      access.groupScopes.includes('PUTRI'))

  const reconciliation = useScheduleReconciliation(
    hasFullReconciliationAccess,
    25,
    () => {
      void refreshSession()
    },
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            PENGAJARAN &amp; PENJADWALAN
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Rekonsiliasi Jadwal Pelajaran
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Tinjau jadwal berinterval terbalik dan jadwal aktif yang saling
            bertabrakan lintas seluruh asrama dan kelompok
          </p>
        </div>

        <Link
          to="/teaching/schedules"
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          <ArrowLeft aria-hidden="true" size={14} />
          Kembali ke Jadwal
        </Link>
      </div>

      {access.status === 'ready' && !hasFullReconciliationAccess ? (
        <Alert
          variant="destructive"
          className="border-destructive/30 bg-destructive/5"
        >
          <ShieldAlert aria-hidden="true" />
          <AlertTitle>Akses Rekonsiliasi Jadwal Terbatas</AlertTitle>
          <AlertDescription className="space-y-2">
            <p>
              Rekonsiliasi jadwal hanya dapat diakses oleh pengguna dengan izin{' '}
              <code>dormitory.schedule:view</code>, mode{' '}
              <strong>Semua Asrama</strong>, dan akses kedua kelompok{' '}
              <strong>PUTRA</strong> serta <strong>PUTRI</strong>.
            </p>
            <Link
              to="/teaching/schedules"
              className={buttonVariants({ size: 'xs', variant: 'outline' })}
            >
              <CalendarDays aria-hidden="true" size={13} />
              Lihat Daftar Jadwal Sesuai Cakupan
            </Link>
          </AlertDescription>
        </Alert>
      ) : (
        <ScheduleReconciliationPanel
          status={reconciliation.status}
          items={reconciliation.items}
          pagination={reconciliation.pagination}
          requestId={reconciliation.requestId}
          errorCode={reconciliation.errorCode}
          errorMessage={reconciliation.errorMessage}
          page={reconciliation.page}
          search={reconciliation.search}
          onPageChange={reconciliation.setPage}
          onApplySearch={reconciliation.applySearch}
          onResetSearch={reconciliation.resetSearch}
          onRetry={reconciliation.retry}
        />
      )}
    </div>
  )
}
