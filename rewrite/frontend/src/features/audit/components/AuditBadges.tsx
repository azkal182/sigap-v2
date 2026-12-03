import {
  Activity,
  CheckCircle2,
  KeyRound,
  Shield,
  ShieldAlert,
  Users,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type { AuditOutcome, AuditSource } from '../api/audit'
import {
  AUDIT_OUTCOME_LABELS,
  AUDIT_SOURCE_LABELS,
} from '../schemas/audit-filters'

export function AuditSourceBadge({ source }: { source: AuditSource }) {
  const Icon =
    source === 'identity'
      ? KeyRound
      : source === 'student'
        ? Users
        : source === 'access'
          ? Shield
          : Activity

  return (
    <Badge variant="outline" className="gap-1">
      <Icon aria-hidden="true" size={12} />
      <span>{AUDIT_SOURCE_LABELS[source]}</span>
    </Badge>
  )
}

export function AuditOutcomeBadge({ outcome }: { outcome: AuditOutcome }) {
  if (outcome === 'denied') {
    return (
      <Badge variant="destructive" className="gap-1">
        <ShieldAlert aria-hidden="true" size={12} />
        <span>{AUDIT_OUTCOME_LABELS[outcome]}</span>
      </Badge>
    )
  }

  return (
    <Badge variant="secondary" className="gap-1">
      <CheckCircle2 aria-hidden="true" size={12} />
      <span>{AUDIT_OUTCOME_LABELS[outcome]}</span>
    </Badge>
  )
}
