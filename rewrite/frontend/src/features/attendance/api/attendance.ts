import {
  ApiClientError,
  apiRequest,
  type ApiPaginationMeta,
  type ApiSuccessEnvelope,
} from '@/lib/api-client'
import type { components, operations } from '@/lib/api.generated'

export type AttendanceStatus =
  operations['submitAttendance']['requestBody']['content']['application/json']['records'][number]['status']

export type AttendancePreviewData =
  components['schemas']['AttendancePreviewResponse']['data']
export type AttendancePreviewRecord =
  AttendancePreviewData['records'][number]
export type AttendancePreviewQuery = NonNullable<
  operations['previewAttendance']['parameters']['query']
>

export type SubmitAttendanceRequest =
  operations['submitAttendance']['requestBody']['content']['application/json']
export type SubmitAttendanceRecordInput =
  SubmitAttendanceRequest['records'][number]

export type AttendanceCorrectionRecord =
  components['schemas']['AttendanceCorrectionListResponse']['data'][number]
export type AttendanceCorrectionSource = AttendanceCorrectionRecord['source']
export type AttendanceCorrectionListQuery = NonNullable<
  operations['listAttendanceCorrectionRecords']['parameters']['query']
>
export type CorrectAttendanceRequest =
  operations['correctAttendance']['requestBody']['content']['application/json']

export type AttendanceMonitorItem =
  components['schemas']['AttendanceMonitorResponse']['data'][number]
export type AttendanceMonitorState = AttendanceMonitorItem['state']
export type AttendanceMonitorQuery = NonNullable<
  operations['monitorAttendance']['parameters']['query']
>

export type StudentAttendanceHistoryItem =
  components['schemas']['LegacyAttendanceHistoryListResponse']['data'][number]
export type StudentAttendanceHistoryQuery = NonNullable<
  operations['listStudentAttendanceHistory']['parameters']['query']
>

export type TeacherAttendanceRecord =
  components['schemas']['TeacherAttendanceRecord']
export type TeacherAttendanceListQuery = NonNullable<
  operations['listTeacherAttendance']['parameters']['query']
>
export type CorrectTeacherAttendanceRequest =
  operations['correctTeacherAttendance']['requestBody']['content']['application/json']
export interface PaginatedTeacherAttendance {
  items: TeacherAttendanceRecord[]
  pagination: ApiPaginationMeta
  requestId: string
}

export interface PaginatedCorrectionRecords {
  items: AttendanceCorrectionRecord[]
  pagination: ApiPaginationMeta
  requestId: string
}

export type AttendanceMonitorSummary = NonNullable<
  components['schemas']['AttendanceMonitorResponse']['meta']['summary']
>

export interface PaginatedAttendanceMonitor {
  items: AttendanceMonitorItem[]
  pagination: ApiPaginationMeta
  summary: AttendanceMonitorSummary | null
  requestId: string
}

export interface PaginatedStudentAttendanceHistory {
  items: StudentAttendanceHistoryItem[]
  pagination: ApiPaginationMeta
  requestId: string
}

const VALID_STATUSES = new Set<AttendanceStatus>([
  'PRESENT',
  'SICK',
  'PERMIT',
  'ABSENT',
])
const VALID_CORRECTION_SOURCES = new Set<AttendanceCorrectionSource>([
  'CURRENT',
  'LEGACY',
])
const VALID_MONITOR_STATES = new Set<AttendanceMonitorState>([
  'OPEN',
  'SAVED',
  'NEEDS_RECONCILIATION',
])

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isStatus(value: unknown): value is AttendanceStatus {
  return typeof value === 'string' && VALID_STATUSES.has(value as AttendanceStatus)
}

function isNullableStatus(value: unknown): value is AttendanceStatus | null {
  return value === null || isStatus(value)
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isNullableNonNegativeInt(value: unknown): value is number | null {
  return value === null || isNonNegativeInt(value)
}

function parseIdResponse(raw: unknown, requestId: string): { id: string } {
  if (!isObject(raw) || !isNonEmptyString(raw.id)) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format respons ID absensi dari server tidak valid.',
      requestId,
    })
  }
  return { id: raw.id }
}

function parsePreviewRecord(
  raw: unknown,
  requestId: string,
): AttendancePreviewRecord {
  if (
    !isObject(raw) ||
    !isNullableString(raw.recordId) ||
    !isNonEmptyString(raw.studentId) ||
    !isNonEmptyString(raw.name) ||
    !isNullableStatus(raw.status) ||
    !isNullableNonNegativeInt(raw.revision) ||
    !(
      raw.defaultSource === null ||
      raw.defaultSource === 'LEGACY_PERMIT' ||
      raw.defaultSource === 'SECURITY_GATE' ||
      raw.defaultSource === 'HEALTH_VISIT'
    ) ||
    typeof raw.permitConflict !== 'boolean'
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format item roster pratinjau absensi tidak valid.',
      requestId,
    })
  }
  return {
    recordId: raw.recordId,
    studentId: raw.studentId,
    name: raw.name,
    status: raw.status,
    revision: raw.revision,
    defaultSource: raw.defaultSource,
    permitConflict: raw.permitConflict,
  }
}

function parsePreviewData(
  raw: unknown,
  requestId: string,
): AttendancePreviewData {
  if (
    !isObject(raw) ||
    !isNonEmptyString(raw.scheduleId) ||
    !isNonEmptyString(raw.date) ||
    typeof raw.alreadySubmitted !== 'boolean' ||
    !Array.isArray(raw.records)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format respons pratinjau absensi tidak valid.',
      requestId,
    })
  }
  const scheduleRaw = raw.schedule
  const schedule =
    isObject(scheduleRaw) &&
    isNonEmptyString(scheduleRaw.classId) &&
    isNonEmptyString(scheduleRaw.className) &&
    isNonEmptyString(scheduleRaw.dormitoryName) &&
    isNonEmptyString(scheduleRaw.subjectName) &&
    isNonEmptyString(scheduleRaw.teacherName) &&
    typeof scheduleRaw.slotNumber === 'number' &&
    typeof scheduleRaw.startTime === 'string' &&
    typeof scheduleRaw.endTime === 'string'
      ? {
          classId: scheduleRaw.classId,
          className: scheduleRaw.className,
          dormitoryName: scheduleRaw.dormitoryName,
          subjectName: scheduleRaw.subjectName,
          teacherName: scheduleRaw.teacherName,
          slotNumber: scheduleRaw.slotNumber,
          startTime: scheduleRaw.startTime,
          endTime: scheduleRaw.endTime,
        }
      : undefined

  return {
    scheduleId: raw.scheduleId,
    date: raw.date,
    alreadySubmitted: raw.alreadySubmitted,
    schedule,
    records: raw.records.map((item) => parsePreviewRecord(item, requestId)),
  }
}

function parseCorrectionRecord(
  raw: unknown,
  requestId: string,
): AttendanceCorrectionRecord {
  if (
    !isObject(raw) ||
    !isNonEmptyString(raw.recordId) ||
    !isNonEmptyString(raw.studentId) ||
    !isNonEmptyString(raw.name) ||
    !isStatus(raw.status) ||
    !isNonNegativeInt(raw.revision) ||
    !isNullableString(raw.sessionId) ||
    !isNonEmptyString(raw.scheduleId) ||
    typeof raw.slotNumber !== 'number' ||
    !Number.isInteger(raw.slotNumber) ||
    typeof raw.source !== 'string' ||
    !VALID_CORRECTION_SOURCES.has(raw.source as AttendanceCorrectionSource) ||
    typeof raw.needsReconciliation !== 'boolean'
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data record koreksi absensi tidak valid.',
      requestId,
    })
  }
  return {
    recordId: raw.recordId,
    studentId: raw.studentId,
    name: raw.name,
    status: raw.status,
    revision: raw.revision,
    sessionId: raw.sessionId,
    scheduleId: raw.scheduleId,
    slotNumber: raw.slotNumber,
    source: raw.source as AttendanceCorrectionSource,
    needsReconciliation: raw.needsReconciliation,
  }
}

function parseMonitorItem(
  raw: unknown,
  requestId: string,
): AttendanceMonitorItem {
  if (
    !isObject(raw) ||
    !isNonEmptyString(raw.scheduleId) ||
    !isNonEmptyString(raw.classId) ||
    !isNonEmptyString(raw.className) ||
    !isNonEmptyString(raw.dormitoryId) ||
    !isNonEmptyString(raw.dormitoryName) ||
    !isNonEmptyString(raw.subjectName) ||
    !isNonEmptyString(raw.teacherName) ||
    typeof raw.slotNumber !== 'number' ||
    !Number.isInteger(raw.slotNumber) ||
    typeof raw.state !== 'string' ||
    !VALID_MONITOR_STATES.has(raw.state as AttendanceMonitorState)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data monitoring absensi tidak valid.',
      requestId,
    })
  }
  return {
    scheduleId: raw.scheduleId,
    classId: raw.classId,
    className: raw.className,
    dormitoryId: raw.dormitoryId,
    dormitoryName: raw.dormitoryName,
    subjectName: raw.subjectName,
    teacherName: raw.teacherName,
    slotNumber: raw.slotNumber,
    state: raw.state as AttendanceMonitorState,
  }
}

function parseStudentHistoryItem(
  raw: unknown,
  requestId: string,
): StudentAttendanceHistoryItem {
  if (
    !isObject(raw) ||
    !isNonEmptyString(raw.id) ||
    !isNonEmptyString(raw.scheduleId) ||
    !isNonEmptyString(raw.classId) ||
    !isNonEmptyString(raw.className) ||
    !isNonEmptyString(raw.dormitoryId) ||
    !isNonEmptyString(raw.dormitoryName) ||
    !isNonEmptyString(raw.subjectName) ||
    typeof raw.slotNumber !== 'number' ||
    !Number.isInteger(raw.slotNumber) ||
    !isNonEmptyString(raw.dateKey) ||
    !isStatus(raw.status) ||
    !isNullableStatus(raw.sourceStatus) ||
    !isNonNegativeInt(raw.revision) ||
    typeof raw.autoFromPermit !== 'boolean' ||
    typeof raw.needsReconciliation !== 'boolean'
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format riwayat absensi santri tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    scheduleId: raw.scheduleId,
    classId: raw.classId,
    className: raw.className,
    dormitoryId: raw.dormitoryId,
    dormitoryName: raw.dormitoryName,
    subjectName: raw.subjectName,
    slotNumber: raw.slotNumber,
    dateKey: raw.dateKey,
    status: raw.status,
    sourceStatus: raw.sourceStatus,
    revision: raw.revision,
    autoFromPermit: raw.autoFromPermit,
    needsReconciliation: raw.needsReconciliation,
  }
}

export async function fetchAttendancePreview(
  query: AttendancePreviewQuery,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<AttendancePreviewData>> {
  const params = new URLSearchParams()
  params.set('scheduleId', query.scheduleId)
  params.set('date', query.date)
  const envelope = await apiRequest<unknown>(
    `/api/v1/attendance/preview?${params.toString()}`,
    { signal },
  )
  return {
    data: parsePreviewData(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function submitAttendance(
  payload: SubmitAttendanceRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>('/api/v1/attendance', {
    method: 'POST',
    body: payload,
    signal,
  })
  return {
    data: parseIdResponse(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function fetchCorrectionRecords(
  query: AttendanceCorrectionListQuery,
  signal?: AbortSignal,
): Promise<PaginatedCorrectionRecords> {
  const params = new URLSearchParams()
  params.set('classId', query.classId)
  params.set('date', query.date)
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  const envelope = await apiRequest<unknown>(
    `/api/v1/attendance/correction-records?${params.toString()}`,
    { signal },
  )
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar koreksi absensi atau pagination tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    items: envelope.data.map((item) =>
      parseCorrectionRecord(item, envelope.meta.requestId),
    ),
    pagination: envelope.meta.pagination,
    requestId: envelope.meta.requestId,
  }
}

export async function correctAttendanceRecord(
  recordId: string,
  payload: CorrectAttendanceRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/attendance/records/${encodeURIComponent(recordId)}`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  )
  return {
    data: parseIdResponse(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function fetchAttendanceMonitor(
  query: AttendanceMonitorQuery = {},
  signal?: AbortSignal,
): Promise<PaginatedAttendanceMonitor> {
  const params = new URLSearchParams()
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  if (query.state) params.set('state', query.state)
  if (query.dormitoryId) params.set('dormitoryId', query.dormitoryId)
  if (query.search) params.set('search', query.search)
  const qs = params.toString()
  const path = qs
    ? `/api/v1/attendance/monitor?${qs}`
    : '/api/v1/attendance/monitor'
  const envelope = await apiRequest<unknown>(path, { signal })
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar monitoring absensi atau pagination tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  const metaRaw = envelope.meta as unknown as Record<string, unknown>
  const summaryRaw = metaRaw.summary
  const summary: AttendanceMonitorSummary | null =
    isObject(summaryRaw) &&
    isNonNegativeInt(summaryRaw.open) &&
    isNonNegativeInt(summaryRaw.saved) &&
    isNonNegativeInt(summaryRaw.needsReconciliation) &&
    isNonNegativeInt(summaryRaw.total)
      ? {
          open: summaryRaw.open,
          saved: summaryRaw.saved,
          needsReconciliation: summaryRaw.needsReconciliation,
          total: summaryRaw.total,
        }
      : null
  return {
    items: envelope.data.map((item) =>
      parseMonitorItem(item, envelope.meta.requestId),
    ),
    pagination: envelope.meta.pagination,
    summary,
    requestId: envelope.meta.requestId,
  }
}

export async function fetchStudentAttendanceHistory(
  studentId: string,
  query: StudentAttendanceHistoryQuery = {},
  signal?: AbortSignal,
): Promise<PaginatedStudentAttendanceHistory> {
  const params = new URLSearchParams()
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  const qs = params.toString()
  const base = `/api/v1/students/${encodeURIComponent(studentId)}/attendance-history`
  const path = qs ? `${base}?${qs}` : base
  const envelope = await apiRequest<unknown>(path, { signal })
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format riwayat absensi santri atau pagination tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    items: envelope.data.map((item) =>
      parseStudentHistoryItem(item, envelope.meta.requestId),
    ),
    pagination: envelope.meta.pagination,
    requestId: envelope.meta.requestId,
  }
}

function parseTeacherAttendanceRecord(
  raw: unknown,
  requestId: string,
): TeacherAttendanceRecord {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    typeof raw.teacherId !== 'string' ||
    typeof raw.teacherName !== 'string' ||
    typeof raw.scheduleId !== 'string' ||
    typeof raw.classId !== 'string' ||
    typeof raw.className !== 'string' ||
    typeof raw.dormitoryId !== 'string' ||
    typeof raw.dormitoryName !== 'string' ||
    typeof raw.subjectName !== 'string' ||
    typeof raw.slotNumber !== 'number' ||
    typeof raw.dateKey !== 'string' ||
    typeof raw.status !== 'string' ||
    !VALID_STATUSES.has(raw.status as AttendanceStatus) ||
    !(
      raw.sourceStatus === null ||
      (typeof raw.sourceStatus === 'string' &&
        VALID_STATUSES.has(raw.sourceStatus as AttendanceStatus))
    ) ||
    (raw.source !== 'CURRENT' && raw.source !== 'LEGACY') ||
    !(
      raw.roleInSession === null ||
      raw.roleInSession === 'PRIMARY' ||
      raw.roleInSession === 'SUBSTITUTE' ||
      raw.roleInSession === 'OVERRIDE'
    ) ||
    !(
      raw.filledByMode === null ||
      raw.filledByMode === 'PRIMARY' ||
      raw.filledByMode === 'SUBSTITUTE' ||
      raw.filledByMode === 'AUTHORIZED_OVERRIDE'
    ) ||
    typeof raw.revision !== 'number' ||
    typeof raw.legacyAbsentDisclaimer !== 'boolean'
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data kehadiran pengajar dari server tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    teacherId: raw.teacherId,
    teacherName: raw.teacherName,
    scheduleId: raw.scheduleId,
    classId: raw.classId,
    className: raw.className,
    dormitoryId: raw.dormitoryId,
    dormitoryName: raw.dormitoryName,
    subjectName: raw.subjectName,
    slotNumber: raw.slotNumber,
    dateKey: raw.dateKey,
    status: raw.status as AttendanceStatus,
    sourceStatus: raw.sourceStatus as AttendanceStatus | null,
    source: raw.source,
    roleInSession: raw.roleInSession,
    filledByMode: raw.filledByMode,
    revision: raw.revision,
    legacyAbsentDisclaimer: raw.legacyAbsentDisclaimer,
  }
}

export async function fetchTeacherAttendanceList(
  query: TeacherAttendanceListQuery = {},
  signal?: AbortSignal,
): Promise<PaginatedTeacherAttendance> {
  const params = new URLSearchParams()
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  if (query.teacherId) params.set('teacherId', query.teacherId)
  if (query.dormitoryId) params.set('dormitoryId', query.dormitoryId)
  if (query.status) params.set('status', query.status)
  if (query.source) params.set('source', query.source)
  if (query.from) params.set('from', query.from)
  if (query.to) params.set('to', query.to)
  const qs = params.toString()
  const path = qs
    ? `/api/v1/attendance/teachers?${qs}`
    : '/api/v1/attendance/teachers'
  const envelope = await apiRequest<unknown>(path, { signal })
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar kehadiran pengajar atau pagination tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    items: envelope.data.map((item) =>
      parseTeacherAttendanceRecord(item, envelope.meta.requestId),
    ),
    pagination: envelope.meta.pagination,
    requestId: envelope.meta.requestId,
  }
}

export async function correctTeacherAttendance(
  recordId: string,
  payload: CorrectTeacherAttendanceRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ updated: true }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/attendance/teachers/${encodeURIComponent(recordId)}`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  )
  if (!isObject(envelope.data) || envelope.data.updated !== true) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format respons koreksi kehadiran pengajar tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    data: { updated: true },
    meta: { requestId: envelope.meta.requestId },
  }
}
