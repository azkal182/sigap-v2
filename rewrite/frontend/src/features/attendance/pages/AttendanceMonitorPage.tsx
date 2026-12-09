import { ClipboardCheck, Edit3, ShieldAlert } from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { buttonVariants } from '@/components/ui/button'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import { AttendanceMonitorPanel } from '../components/AttendanceMonitorPanel'
import { useAttendanceMonitor } from '../hooks/use-attendance-monitor'
import { getTodayJakartaDate } from '../schemas/attendance-schemas'

export function AttendanceMonitorPage() {
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const todayDate = useMemo(() => getTodayJakartaDate(), [])

  const canMonitor =
    access.status === 'error' ||
    (access.status === 'ready' && access.hasPermission('attendance', 'monitor'))
  const canViewAttendance =
    access.status === 'ready' && access.hasPermission('attendance', 'view')
  const canCorrectAttendance =
    access.status === 'ready' && access.hasPermission('attendance', 'correct')

  const monitor = useAttendanceMonitor(canMonitor, 25, () => {
    void refreshSession()
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            ABSENSI HARIAN (WIB)
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Monitoring Absensi Hari Ini
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Pantau jadwal yang belum diisi, sudah tersimpan, atau memerlukan
            rekonsiliasi pada cakupan asrama Anda
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canViewAttendance && (
            <Link
              to="/attendance"
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              <ClipboardCheck aria-hidden="true" size={14} />
              Isi Absensi
            </Link>
          )}
          {canCorrectAttendance && (
            <Link
              to="/attendance/corrections"
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              <Edit3 aria-hidden="true" size={14} />
              Koreksi Absensi
            </Link>
          )}
        </div>
      </div>

      {access.status === 'ready' && !canMonitor ? (
        <Alert
          variant="destructive"
          className="border-destructive/30 bg-destructive/5"
        >
          <ShieldAlert aria-hidden="true" />
          <AlertTitle>Akses Monitoring Absensi Ditolak</AlertTitle>
          <AlertDescription>
            Halaman pemantauan absensi hanya dapat diakses oleh petugas yang
            memiliki izin <code>attendance:monitor</code>.
          </AlertDescription>
        </Alert>
      ) : (
        <AttendanceMonitorPanel
          todayDate={todayDate}
          status={monitor.status}
          items={monitor.items}
          pagination={monitor.pagination}
          summary={monitor.summary}
          page={monitor.page}
          stateFilter={monitor.stateFilter}
          search={monitor.search}
          requestId={monitor.requestId}
          errorCode={monitor.errorCode}
          errorMessage={monitor.errorMessage}
          canViewAttendance={canViewAttendance}
          canCorrectAttendance={canCorrectAttendance}
          onApplyFilters={monitor.applyFilters}
          onResetFilters={monitor.resetFilters}
          onPageChange={monitor.setPage}
          onRetry={monitor.retry}
        />
      )}
    </div>
  )
}
