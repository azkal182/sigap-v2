import { AlertTriangle, CheckCircle2, Clock } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type {
  AttendanceMonitorState,
  AttendanceStatus,
} from '../api/attendance'
import {
  ATTENDANCE_STATUS_LABELS,
  MONITOR_STATE_LABELS,
} from '../schemas/attendance-schemas'

export function AttendanceStatusBadge({
  status,
}: {
  status: AttendanceStatus
}) {
  const styles: Record<AttendanceStatus, string> = {
    PRESENT:
      'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200',
    SICK: 'border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200',
    PERMIT: 'border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200',
    ABSENT:
      'border-destructive/40 bg-destructive/10 text-destructive dark:text-red-300',
  }

  return (
    <Badge variant="outline" className={styles[status]}>
      {ATTENDANCE_STATUS_LABELS[status]}
    </Badge>
  )
}

export function AttendanceMonitorStateBadge({
  state,
}: {
  state: AttendanceMonitorState
}) {
  if (state === 'SAVED') {
    return (
      <Badge
        variant="outline"
        className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
      >
        <CheckCircle2 aria-hidden="true" size={11} />
        {MONITOR_STATE_LABELS.SAVED} (SAVED)
      </Badge>
    )
  }

  if (state === 'NEEDS_RECONCILIATION') {
    return (
      <Badge variant="destructive" className="gap-1">
        <AlertTriangle aria-hidden="true" size={11} />
        {MONITOR_STATE_LABELS.NEEDS_RECONCILIATION} (NEEDS_RECONCILIATION)
      </Badge>
    )
  }

  return (
    <Badge
      variant="outline"
      className="gap-1 border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
    >
      <Clock aria-hidden="true" size={11} />
      {MONITOR_STATE_LABELS.OPEN} (OPEN)
    </Badge>
  )
}
