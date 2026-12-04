import { CalendarDays, Clock } from 'lucide-react'
import { Link } from 'react-router'
import { buttonVariants } from '@/components/ui/button'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import { TeacherListPanel } from '../components/TeacherListPanel'
import { useTeachersList } from '../hooks/use-teachers-list'
import {
  SCHEDULE_VIEW_PERMISSIONS,
  SLOT_VIEW_PERMISSIONS,
  TEACHER_CREATE_PERMISSIONS,
} from '../schemas/teaching-schemas'

export function TeachersPage() {
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const list = useTeachersList(25, () => {
    void refreshSession()
  })

  const canCreateTeacher =
    access.status === 'ready' &&
    access.hasAnyPermission(TEACHER_CREATE_PERMISSIONS)
  const canViewAdminUsers =
    access.status === 'ready' && access.hasPermission('user', 'view')
  const canViewSlots =
    access.status === 'ready' && access.hasAnyPermission(SLOT_VIEW_PERMISSIONS)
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
            Pengajar &amp; Penugasan Mengajar
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Kelola profil pengajar, penugasan asrama mengajar, status aktif, dan
            pengajar pengganti tetap
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canViewSlots && (
            <Link
              to="/teaching/slots"
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              <Clock aria-hidden="true" size={14} />
              Slot Waktu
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

      <TeacherListPanel
        status={list.status}
        teachers={list.teachers}
        pagination={list.pagination}
        requestId={list.requestId}
        errorCode={list.errorCode}
        errorMessage={list.errorMessage}
        page={list.page}
        search={list.search}
        dormitoryId={list.dormitoryId}
        activeFilter={list.activeFilter}
        manageableDormitories={access.dormitories}
        canCreateTeacher={canCreateTeacher}
        canViewAdminUsers={canViewAdminUsers}
        onPageChange={list.setPage}
        onApplyFilters={list.applyFilters}
        onResetFilters={list.resetFilters}
        onRetry={list.retry}
        onCreated={list.retry}
        onUnauthenticated={() => {
          void refreshSession()
        }}
      />
    </div>
  )
}
