import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  HelpCircle,
  Loader2,
  XCircle,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import type {
  ShadowComparisonStatus,
  ShadowCoverageState,
  ShadowExecutionStatus,
} from '../api/shadow'
import {
  SHADOW_COMPARISON_STATUS_LABELS,
  SHADOW_COVERAGE_STATE_LABELS,
  SHADOW_EXECUTION_STATUS_LABELS,
} from '../schemas/shadow-filters'

export function ShadowExecutionStatusBadge({
  status,
}: {
  status: ShadowExecutionStatus
}) {
  if (status === 'SUCCEEDED') {
    return (
      <Badge
        variant="outline"
        className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
      >
        <CheckCircle2 aria-hidden="true" size={11} />
        {SHADOW_EXECUTION_STATUS_LABELS[status]}
      </Badge>
    )
  }
  if (status === 'FAILED') {
    return (
      <Badge variant="destructive" className="gap-1">
        <XCircle aria-hidden="true" size={11} />
        {SHADOW_EXECUTION_STATUS_LABELS[status]}
      </Badge>
    )
  }
  if (status === 'PROCESSING') {
    return (
      <Badge
        variant="outline"
        className="gap-1 border-sky-500/40 bg-sky-500/10 text-sky-900 dark:text-sky-200"
      >
        <Loader2 aria-hidden="true" size={11} />
        {SHADOW_EXECUTION_STATUS_LABELS[status]}
      </Badge>
    )
  }
  return (
    <Badge
      variant="outline"
      className="gap-1 border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
    >
      <Clock aria-hidden="true" size={11} />
      {SHADOW_EXECUTION_STATUS_LABELS[status]}
    </Badge>
  )
}

export function ShadowComparisonStatusBadge({
  status,
}: {
  status: ShadowComparisonStatus
}) {
  if (status === 'MATCH') {
    return (
      <Badge
        variant="outline"
        className="gap-1 border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
      >
        <CheckCircle2 aria-hidden="true" size={11} />
        {SHADOW_COMPARISON_STATUS_LABELS[status]}
      </Badge>
    )
  }
  if (status === 'MISMATCH') {
    return (
      <Badge variant="destructive" className="gap-1">
        <AlertTriangle aria-hidden="true" size={11} />
        {SHADOW_COMPARISON_STATUS_LABELS[status]}
      </Badge>
    )
  }
  if (status === 'INTENTIONAL_DIFF') {
    return (
      <Badge
        variant="outline"
        className="gap-1 border-sky-500/40 bg-sky-500/10 text-sky-900 dark:text-sky-200"
      >
        {SHADOW_COMPARISON_STATUS_LABELS[status]}
      </Badge>
    )
  }
  return (
    <Badge variant="secondary" className="gap-1">
      <HelpCircle aria-hidden="true" size={11} />
      {SHADOW_COMPARISON_STATUS_LABELS[status]}
    </Badge>
  )
}

export function ShadowCoverageBadge({ state }: { state: ShadowCoverageState }) {
  if (state === 'CAPTURED') {
    return (
      <Badge
        variant="outline"
        className="border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
      >
        {SHADOW_COVERAGE_STATE_LABELS[state]}
      </Badge>
    )
  }
  if (state === 'PARTIAL') {
    return (
      <Badge
        variant="outline"
        className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
      >
        {SHADOW_COVERAGE_STATE_LABELS[state]}
      </Badge>
    )
  }
  return (
    <Badge variant="secondary">{SHADOW_COVERAGE_STATE_LABELS[state]}</Badge>
  )
}
