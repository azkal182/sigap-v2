import { AlertTriangle, Clock, GraduationCap } from 'lucide-react'
import { Link } from 'react-router'
import { buttonVariants } from '@/components/ui/button'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import { SchedulesPanel } from '../components/SchedulesPanel'
import { useSchedulesList } from '../hooks/use-schedules-list'
import {
  SCHEDULE_CLOSE_PERMISSIONS,
  SCHEDULE_CREATE_PERMISSIONS,
  SCHEDULE_EDIT_PERMISSIONS,
  SLOT_VIEW_PERMISSIONS,
  TEACHER_VIEW_PERMISSIONS,
} from '../schemas/teaching-schemas'

export function SchedulesPage() {
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const list = useSchedulesList(25, () => {
    void refreshSession()
  })

  const canViewTeachers =
    access.status === 'ready' &&
    access.hasAnyPermission(TEACHER_VIEW_PERMISSIONS)
  const canViewSlots =
    access.status === 'ready' && access.hasAnyPermission(SLOT_VIEW_PERMISSIONS)
  const canViewDormitoryStructure =
    access.status === 'ready' && access.hasPermission('dormitory', 'view')
  const canCreateSchedule =
    access.status === 'ready' &&
    access.hasAnyPermission(SCHEDULE_CREATE_PERMISSIONS)
  const canEditSchedule =
    access.status === 'ready' &&
    access.hasAnyPermission(SCHEDULE_EDIT_PERMISSIONS)
  const canCloseSchedule =
    access.status === 'ready' &&
    access.hasAnyPermission(SCHEDULE_CLOSE_PERMISSIONS)
  const canViewAttendance =
    access.status === 'ready' && access.hasPermission('attendance', 'view')

  const canViewReconciliation =
    access.status === 'ready' &&
    access.hasPermission('dormitory.schedule', 'view') &&
    access.allDormitories &&
    access.groupScopes.includes('PUTRA') &&
    access.groupScopes.includes('PUTRI')

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            PENGAJARAN &amp; PENJADWALAN
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Jadwal Pelajaran
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Filter, buat, ganti, dan akhiri jadwal pelajaran dengan konfirmasi
            eksplisit saat terjadi bentrok
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canViewTeachers && (
            <Link
              to="/teaching/teachers"
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              <GraduationCap aria-hidden="true" size={14} />
              Pengajar
            </Link>
          )}
          {canViewSlots && (
            <Link
              to="/teaching/slots"
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              <Clock aria-hidden="true" size={14} />
              Slot Waktu
            </Link>
          )}
          {canViewReconciliation && (
            <Link
              to="/teaching/schedules/reconciliation"
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              <AlertTriangle aria-hidden="true" size={14} />
              Rekonsiliasi Jadwal
            </Link>
          )}
        </div>
      </div>

      <SchedulesPanel
        status={list.status}
        schedules={list.schedules}
        pagination={list.pagination}
        requestId={list.requestId}
        errorCode={list.errorCode}
        errorMessage={list.errorMessage}
        page={list.page}
        filters={list.filters}
        manageableDormitories={access.dormitories}
        accessReady={access.status === 'ready'}
        canViewTeachers={canViewTeachers}
        canViewSlots={canViewSlots}
        canViewDormitoryStructure={canViewDormitoryStructure}
        canCreateSchedule={canCreateSchedule}
        canEditSchedule={canEditSchedule}
        canCloseSchedule={canCloseSchedule}
        canViewAttendance={canViewAttendance}
        onPageChange={list.setPage}
        onApplyFilters={list.applyFilters}
        onResetFilters={list.resetFilters}
        onRetry={list.retry}
        onUnauthenticated={() => {
          void refreshSession()
        }}
      />
    </div>
  )
}
