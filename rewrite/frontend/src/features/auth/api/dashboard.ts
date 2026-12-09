import { ApiClientError, apiRequest } from '@/lib/api-client'
import type { components } from '@/lib/api.generated'

export type DashboardSummaryData =
  components['schemas']['DashboardSummaryResponse']['data']

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonNegInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

export async function fetchDashboardSummary(
  signal?: AbortSignal,
): Promise<DashboardSummaryData> {
  const envelope = await apiRequest<unknown>('/api/v1/dashboard/summary', {
    signal,
  })
  const raw = envelope.data
  if (!isObject(raw) || typeof raw.date !== 'string') {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format ringkasan beranda tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }

  const attendance =
    raw.attendance === null
      ? null
      : isObject(raw.attendance) &&
          isNonNegInt(raw.attendance.todayTotalSchedules) &&
          isNonNegInt(raw.attendance.todaySavedSchedules) &&
          isNonNegInt(raw.attendance.todayOpenSchedules) &&
          (raw.attendance.scopeMode === 'MONITOR' ||
            raw.attendance.scopeMode === 'SELF')
        ? {
            todayTotalSchedules: raw.attendance.todayTotalSchedules,
            todaySavedSchedules: raw.attendance.todaySavedSchedules,
            todayOpenSchedules: raw.attendance.todayOpenSchedules,
            scopeMode: raw.attendance.scopeMode as 'MONITOR' | 'SELF',
          }
        : null

  const security =
    raw.security === null
      ? null
      : isObject(raw.security) &&
          isNonNegInt(raw.security.activeOutCount) &&
          isNonNegInt(raw.security.overdueCount)
        ? {
            activeOutCount: raw.security.activeOutCount,
            overdueCount: raw.security.overdueCount,
          }
        : null

  const health =
    raw.health === null
      ? null
      : isObject(raw.health) &&
          isNonNegInt(raw.health.activeVisitCount) &&
          isNonNegInt(raw.health.inpatientCount)
        ? {
            activeVisitCount: raw.health.activeVisitCount,
            inpatientCount: raw.health.inpatientCount,
          }
        : null

  const exams =
    raw.exams === null
      ? null
      : isObject(raw.exams) && isNonNegInt(raw.exams.pendingRegistrationCount)
        ? {
            pendingRegistrationCount: raw.exams.pendingRegistrationCount,
          }
        : null

  const students =
    raw.students === null
      ? null
      : isObject(raw.students) && isNonNegInt(raw.students.activeStudentCount)
        ? {
            activeStudentCount: raw.students.activeStudentCount,
          }
        : null

  return {
    date: raw.date,
    attendance,
    security,
    health,
    exams,
    students,
  }
}
