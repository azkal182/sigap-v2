import { ApiClientError, apiRequest } from '@/lib/api-client'
import type { components } from '@/lib/api.generated'

export type AttendanceReportData =
  components['schemas']['AttendanceReportResponse']['data']
export type AcademicProgressReportData =
  components['schemas']['AcademicProgressReportResponse']['data']
export type HomeroomReportData =
  components['schemas']['HomeroomReportResponse']['data']

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export async function fetchAttendanceReport(
  params: { dateFrom?: string; dateTo?: string; dormitoryId?: string } = {},
  signal?: AbortSignal,
): Promise<{ data: AttendanceReportData; requestId: string }> {
  const qs = new URLSearchParams()
  if (params.dateFrom) qs.set('dateFrom', params.dateFrom)
  if (params.dateTo) qs.set('dateTo', params.dateTo)
  if (params.dormitoryId) qs.set('dormitoryId', params.dormitoryId)
  const path = qs.toString()
    ? `/api/v1/reports/attendance?${qs.toString()}`
    : '/api/v1/reports/attendance'
  const env = await apiRequest<unknown>(path, { signal })
  if (
    !isObject(env.data) ||
    !isObject(env.data.summary) ||
    !Array.isArray(env.data.byDormitory) ||
    !Array.isArray(env.data.byClass)
  ) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format laporan kehadiran tidak valid.',
      requestId: env.meta.requestId,
    })
  }
  return {
    data: env.data as unknown as AttendanceReportData,
    requestId: env.meta.requestId,
  }
}

export async function fetchAcademicProgressReport(
  params: {
    dormitoryId?: string
    dormitoryIds?: string[]
    trackId?: string
  } = {},
  signal?: AbortSignal,
): Promise<{ data: AcademicProgressReportData; requestId: string }> {
  const qs = new URLSearchParams()
  if (params.dormitoryIds && params.dormitoryIds.length > 0) {
    qs.set('dormitoryIds', params.dormitoryIds.join(','))
  } else if (params.dormitoryId) {
    qs.set('dormitoryId', params.dormitoryId)
  }
  if (params.trackId) qs.set('trackId', params.trackId)
  const path = qs.toString()
    ? `/api/v1/reports/academic-progress?${qs.toString()}`
    : '/api/v1/reports/academic-progress'
  const env = await apiRequest<unknown>(path, { signal })
  if (
    !isObject(env.data) ||
    !isObject(env.data.summary) ||
    !Array.isArray(env.data.byDormitory) ||
    !Array.isArray(env.data.byTrack)
  ) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format laporan target SKS tidak valid.',
      requestId: env.meta.requestId,
    })
  }
  return {
    data: env.data as unknown as AcademicProgressReportData,
    requestId: env.meta.requestId,
  }
}

export async function fetchHomeroomReport(
  params: { classId?: string; month?: string } = {},
  signal?: AbortSignal,
): Promise<{ data: HomeroomReportData; requestId: string }> {
  const qs = new URLSearchParams()
  if (params.classId) qs.set('classId', params.classId)
  if (params.month) qs.set('month', params.month)
  const path = qs.toString()
    ? `/api/v1/reports/homeroom?${qs.toString()}`
    : '/api/v1/reports/homeroom'
  const env = await apiRequest<unknown>(path, { signal })
  if (
    !isObject(env.data) ||
    typeof env.data.month !== 'string' ||
    !Array.isArray(env.data.classes) ||
    !Array.isArray(env.data.students)
  ) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format laporan wali kelas tidak valid.',
      requestId: env.meta.requestId,
    })
  }
  return {
    data: env.data as unknown as HomeroomReportData,
    requestId: env.meta.requestId,
  }
}

export function studentMonthlyPdfUrl(
  studentId: string,
  month: string,
  classId?: string | null,
): string {
  const qs = new URLSearchParams()
  if (month) qs.set('month', month)
  if (classId) qs.set('classId', classId)
  const query = qs.toString()
  return `/api/v1/reports/student-monthly/${encodeURIComponent(studentId)}/pdf${query ? `?${query}` : ''}`
}

export function homeroomZipUrl(classId: string, month: string): string {
  const qs = month ? `?month=${encodeURIComponent(month)}` : ''
  return `/api/v1/reports/homeroom/${encodeURIComponent(classId)}/zip${qs}`
}
