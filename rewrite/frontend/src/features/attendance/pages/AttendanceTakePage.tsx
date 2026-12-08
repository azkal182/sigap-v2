import { ArrowLeft } from 'lucide-react'
import { useMemo } from 'react'
import { Link, useLocation, useParams } from 'react-router'
import { buttonVariants } from '@/components/ui/button'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import {
  AttendanceTakePanel,
  type AttendanceScheduleContext,
} from '../components/AttendanceTakePanel'
import { useAttendancePreview } from '../hooks/use-attendance-preview'
import { getTodayJakartaDate } from '../schemas/attendance-schemas'

interface TakeRouteState {
  scheduleContext?: AttendanceScheduleContext
}

export function AttendanceTakePage() {
  const { scheduleId = '' } = useParams<{ scheduleId: string }>()
  const location = useLocation()
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const todayDate = useMemo(() => getTodayJakartaDate(), [])
  const scheduleContext =
    (location.state as TakeRouteState | null)?.scheduleContext ?? null

  const canCreateAttendance =
    access.status === 'error' ||
    (access.status === 'ready' && access.hasPermission('attendance', 'create'))
  const canCorrectAttendance =
    access.status === 'ready' && access.hasPermission('attendance', 'correct')
  const canViewStudents =
    access.status === 'ready' && access.hasPermission('student', 'view')

  const preview = useAttendancePreview(
    scheduleId,
    todayDate,
    Boolean(scheduleId),
    () => {
      void refreshSession()
    },
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            ABSENSI HARIAN (WIB)
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Pengisian Absensi Kelas
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Periksa pilihan awal izin legacy, lengkapi status seluruh santri,
            lalu simpan dalam satu pengiriman atomik
          </p>
        </div>

        <Link
          to="/attendance"
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          <ArrowLeft aria-hidden="true" size={14} />
          Kembali ke Absensi Hari Ini
        </Link>
      </div>

      <AttendanceTakePanel
        scheduleId={scheduleId}
        date={todayDate}
        scheduleContext={scheduleContext}
        status={preview.status}
        isReloading={preview.isReloading}
        data={preview.data}
        requestId={preview.requestId}
        errorCode={preview.errorCode}
        errorMessage={preview.errorMessage}
        canCreateAttendance={canCreateAttendance}
        canCorrectAttendance={canCorrectAttendance}
        canViewStudents={canViewStudents}
        onReload={preview.reload}
        onUnauthenticated={() => {
          void refreshSession()
        }}
      />
    </div>
  )
}
