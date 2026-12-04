import { CalendarDays, GraduationCap } from 'lucide-react'
import { Link } from 'react-router'
import { buttonVariants } from '@/components/ui/button'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import { ScheduleSlotsPanel } from '../components/ScheduleSlotsPanel'
import { useScheduleSlotsList } from '../hooks/use-schedule-slots-list'
import {
  SCHEDULE_CLOSE_PERMISSIONS,
  SCHEDULE_CREATE_PERMISSIONS,
  SCHEDULE_EDIT_PERMISSIONS,
  SCHEDULE_VIEW_PERMISSIONS,
  TEACHER_VIEW_PERMISSIONS,
} from '../schemas/teaching-schemas'

export function ScheduleSlotsPage() {
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const list = useScheduleSlotsList(25, () => {
    void refreshSession()
  })

  const canCreateSlot =
    access.status === 'ready' &&
    access.hasAnyPermission(SCHEDULE_CREATE_PERMISSIONS)
  const canEditSlot =
    access.status === 'ready' &&
    access.hasAnyPermission(SCHEDULE_EDIT_PERMISSIONS)
  const canCloseSlot =
    access.status === 'ready' &&
    access.hasAnyPermission(SCHEDULE_CLOSE_PERMISSIONS)
  const canViewTeachers =
    access.status === 'ready' &&
    access.hasAnyPermission(TEACHER_VIEW_PERMISSIONS)
  const canViewSchedules =
    access.status === 'ready' &&
    access.hasAnyPermission(SCHEDULE_VIEW_PERMISSIONS)

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            PENGAJARAN &amp; PENJADWALAN
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Slot Waktu Pelajaran
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Kelola nomor slot dan jam belajar (WIB) per asrama beserta
            pembaruan versi slot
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
          {canViewSchedules && (
            <Link
              to="/teaching/schedules"
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              <CalendarDays aria-hidden="true" size={14} />
              Jadwal Pelajaran
            </Link>
          )}
        </div>
      </div>

      <ScheduleSlotsPanel
        status={list.status}
        slots={list.slots}
        pagination={list.pagination}
        requestId={list.requestId}
        errorCode={list.errorCode}
        errorMessage={list.errorMessage}
        page={list.page}
        search={list.search}
        manageableDormitories={access.dormitories}
        canCreateSlot={canCreateSlot}
        canEditSlot={canEditSlot}
        canCloseSlot={canCloseSlot}
        onPageChange={list.setPage}
        onApplySearch={list.applySearch}
        onResetSearch={list.resetSearch}
        onRetry={list.retry}
        onUnauthenticated={() => {
          void refreshSession()
        }}
      />
    </div>
  )
}
