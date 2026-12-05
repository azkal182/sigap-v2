import { ClipboardCheck, Eye, ShieldAlert } from 'lucide-react'
import { useMemo } from 'react'
import { Link, useSearchParams } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { buttonVariants } from '@/components/ui/button'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import { AttendanceCorrectionsPanel } from '../components/AttendanceCorrectionsPanel'
import { useAttendanceCorrectionRecords } from '../hooks/use-attendance-correction-records'
import {
  getTodayJakartaDate,
  isValidBusinessDate,
  UUID_REGEX,
} from '../schemas/attendance-schemas'

export function AttendanceCorrectionsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const todayDate = useMemo(() => getTodayJakartaDate(), [])

  const initialDormitoryId = searchParams.get('dormitoryId') ?? ''
  const rawClassId = searchParams.get('classId') ?? ''
  const rawDate = searchParams.get('date') ?? ''
  const initialClassId = UUID_REGEX.test(rawClassId) ? rawClassId : ''
  const initialDate = isValidBusinessDate(rawDate) ? rawDate : todayDate

  const canCorrect =
    access.status === 'error' ||
    (access.status === 'ready' && access.hasPermission('attendance', 'correct'))
  const canViewDormitoryStructure =
    access.status === 'ready' && access.hasPermission('dormitory', 'view')
  const canViewAttendance =
    access.status === 'ready' && access.hasPermission('attendance', 'view')
  const canMonitor =
    access.status === 'ready' && access.hasPermission('attendance', 'monitor')

  const records = useAttendanceCorrectionRecords(
    initialClassId,
    initialDate,
    canCorrect,
    25,
    () => {
      void refreshSession()
    },
  )

  const handleApplyQuery = (nextClassId: string, nextDate: string) => {
    records.applyQuery(nextClassId, nextDate)
    const nextParams = new URLSearchParams(searchParams)
    nextParams.set('classId', nextClassId)
    nextParams.set('date', nextDate)
    setSearchParams(nextParams, { replace: true })
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            ABSENSI HARIAN (WIB)
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Koreksi Absensi
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Perbaiki status absensi operasional dan arsip legacy secara
            individual dengan verifikasi revisi dan alasan audit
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
          {canMonitor && (
            <Link
              to="/attendance/monitor"
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              <Eye aria-hidden="true" size={14} />
              Monitoring Absensi
            </Link>
          )}
        </div>
      </div>

      {access.status === 'ready' && !canCorrect ? (
        <Alert
          variant="destructive"
          className="border-destructive/30 bg-destructive/5"
        >
          <ShieldAlert aria-hidden="true" />
          <AlertTitle>Akses Koreksi Absensi Ditolak</AlertTitle>
          <AlertDescription>
            Halaman koreksi hanya tersedia bagi petugas dengan izin{' '}
            <code>attendance:correct</code> sesuai cakupan kelas dan asramanya.
          </AlertDescription>
        </Alert>
      ) : (
        <AttendanceCorrectionsPanel
          initialDormitoryId={initialDormitoryId}
          classId={records.classId}
          date={records.date}
          status={records.status}
          records={records.records}
          pagination={records.pagination}
          page={records.page}
          requestId={records.requestId}
          errorCode={records.errorCode}
          errorMessage={records.errorMessage}
          manageableDormitories={access.dormitories}
          canViewDormitoryStructure={canViewDormitoryStructure}
          onApplyQuery={handleApplyQuery}
          onPageChange={records.setPage}
          onReload={records.reload}
          onUnauthenticated={() => {
            void refreshSession()
          }}
        />
      )}
    </div>
  )
}
