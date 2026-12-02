import {
  ArrowLeftRight,
  CheckCircle2,
  GraduationCap,
  MinusCircle,
  Users,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { StudentGroupScope, StudentStatus } from '../api/students'
import {
  STUDENT_GROUP_LABELS,
  STUDENT_STATUS_LABELS,
} from '../schemas/student-filters'

export function StudentStatusBadge({ status }: { status: StudentStatus }) {
  const Icon =
    status === 'ACTIVE'
      ? CheckCircle2
      : status === 'GRADUATED'
        ? GraduationCap
        : status === 'TRANSFERRED'
          ? ArrowLeftRight
          : MinusCircle

  const variant =
    status === 'ACTIVE'
      ? 'default'
      : status === 'GRADUATED'
        ? 'secondary'
        : 'outline'

  return (
    <Badge variant={variant} className="gap-1">
      <Icon aria-hidden="true" size={11} />
      <span>{STUDENT_STATUS_LABELS[status]}</span>
    </Badge>
  )
}

export function StudentGroupBadge({ group }: { group: StudentGroupScope }) {
  return (
    <Badge variant="outline" className="gap-1 font-medium">
      <Users aria-hidden="true" size={11} />
      <span>{STUDENT_GROUP_LABELS[group]}</span>
    </Badge>
  )
}
