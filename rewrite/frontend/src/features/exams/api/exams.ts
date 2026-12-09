import {
  ApiClientError,
  apiRequest,
  type ApiPaginationMeta,
  type ApiSuccessEnvelope,
} from '@/lib/api-client'
import type { components, operations } from '@/lib/api.generated'

export type ExamRegistration = components['schemas']['ExamRegistration']
export type ExamStudentLookupItem =
  components['schemas']['ExamStudentLookupItem']
export type ExamSksLookupItem = components['schemas']['ExamSksLookupItem']
export type ExamResultSummary = components['schemas']['ExamResultSummary']
export type ExamRegistrationListQuery = NonNullable<
  operations['listExamRegistrations']['parameters']['query']
>
export type CreateExamRegistrationRequest =
  components['schemas']['CreateExamRegistrationRequest']
export type CancelExamRegistrationRequest =
  components['schemas']['CancelExamRegistrationRequest']
export type UpsertExamResultRequest =
  components['schemas']['UpsertExamResultRequest']
export type StudentAcademicProgress =
  components['schemas']['StudentAcademicProgress']
export type StudentTrackSksProgressItem =
  components['schemas']['StudentTrackSksProgressItem']

export interface PaginatedExamRegistrations {
  items: ExamRegistration[]
  pagination: ApiPaginationMeta
  requestId: string
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isNullableNumber(value: unknown): value is number | null {
  return value === null || typeof value === 'number'
}

function parseResult(
  raw: unknown,
  requestId: string,
): ExamResultSummary | null {
  if (raw === null) return null
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    typeof raw.score !== 'number' ||
    typeof raw.passingGradeSnapshot !== 'number' ||
    typeof raw.passed !== 'boolean' ||
    typeof raw.attemptNumber !== 'number' ||
    typeof raw.revision !== 'number' ||
    typeof raw.gradedAt !== 'string'
  ) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format hasil ujian dari server tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    score: raw.score,
    passingGradeSnapshot: raw.passingGradeSnapshot,
    passed: raw.passed,
    attemptNumber: raw.attemptNumber,
    revision: raw.revision,
    gradedAt: raw.gradedAt,
  }
}

function parseRegistration(raw: unknown, requestId: string): ExamRegistration {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !isNullableString(raw.legacyId) ||
    typeof raw.studentId !== 'string' ||
    typeof raw.studentName !== 'string' ||
    typeof raw.studentNis !== 'string' ||
    typeof raw.dormitoryId !== 'string' ||
    typeof raw.dormitoryName !== 'string' ||
    (raw.groupScope !== 'PUTRA' && raw.groupScope !== 'PUTRI') ||
    typeof raw.sksVersionId !== 'string' ||
    typeof raw.sksName !== 'string' ||
    !isNullableString(raw.sksKey) ||
    !isNullableString(raw.trackId) ||
    !isNullableString(raw.trackName) ||
    typeof raw.passingGrade !== 'number' ||
    !isNullableString(raw.scheduledAt) ||
    !isNullableString(raw.scheduledDate) ||
    (raw.status !== 'PENDING' &&
      raw.status !== 'COMPLETED' &&
      raw.status !== 'CANCELLED') ||
    (raw.source !== 'OPERATIONAL' && raw.source !== 'LEGACY') ||
    typeof raw.revision !== 'number' ||
    typeof raw.createdAt !== 'string'
  ) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format pendaftaran ujian dari server tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    legacyId: raw.legacyId,
    studentId: raw.studentId,
    studentName: raw.studentName,
    studentNis: raw.studentNis,
    dormitoryId: raw.dormitoryId,
    dormitoryName: raw.dormitoryName,
    groupScope: raw.groupScope,
    sksVersionId: raw.sksVersionId,
    sksName: raw.sksName,
    sksKey: raw.sksKey,
    trackId: raw.trackId,
    trackName: raw.trackName,
    passingGrade: raw.passingGrade,
    scheduledAt: raw.scheduledAt,
    scheduledDate: raw.scheduledDate,
    status: raw.status,
    source: raw.source,
    revision: raw.revision,
    createdAt: raw.createdAt,
    result: parseResult(raw.result, requestId),
  }
}

function parseTrackItem(
  raw: unknown,
  requestId: string,
): StudentTrackSksProgressItem {
  if (
    !isObject(raw) ||
    typeof raw.sksVersionId !== 'string' ||
    !isNullableString(raw.sksKey) ||
    typeof raw.sksName !== 'string' ||
    typeof raw.passingGrade !== 'number' ||
    typeof raw.passed !== 'boolean' ||
    !isNullableNumber(raw.bestScore) ||
    !isNullableNumber(raw.latestScore) ||
    typeof raw.attemptCount !== 'number' ||
    !isNullableNumber(raw.latestAttemptNumber) ||
    typeof raw.hasPendingRegistration !== 'boolean'
  ) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format item progres SKS dari server tidak valid.',
      requestId,
    })
  }
  return {
    sksVersionId: raw.sksVersionId,
    sksKey: raw.sksKey,
    sksName: raw.sksName,
    passingGrade: raw.passingGrade,
    passed: raw.passed,
    bestScore: raw.bestScore,
    latestScore: raw.latestScore,
    attemptCount: raw.attemptCount,
    latestAttemptNumber: raw.latestAttemptNumber,
    hasPendingRegistration: raw.hasPendingRegistration,
  }
}

export async function fetchExamRegistrations(
  query: ExamRegistrationListQuery = {},
  signal?: AbortSignal,
): Promise<PaginatedExamRegistrations> {
  const params = new URLSearchParams()
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  if (query.status) params.set('status', query.status)
  if (query.source) params.set('source', query.source)
  if (query.dormitoryId) params.set('dormitoryId', query.dormitoryId)
  if (query.studentId) params.set('studentId', query.studentId)
  if (query.sksVersionId) params.set('sksVersionId', query.sksVersionId)
  if (query.date) params.set('date', query.date)
  if (query.search) params.set('search', query.search)
  const qs = params.toString()
  const path = qs
    ? `/api/v1/exam-registrations?${qs}`
    : '/api/v1/exam-registrations'
  const envelope = await apiRequest<unknown>(path, { signal })
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar pendaftaran ujian tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    items: envelope.data.map((item) =>
      parseRegistration(item, envelope.meta.requestId),
    ),
    pagination: envelope.meta.pagination,
    requestId: envelope.meta.requestId,
  }
}

export async function lookupExamStudents(
  search: string,
  limit = 15,
  signal?: AbortSignal,
): Promise<ExamStudentLookupItem[]> {
  const params = new URLSearchParams({
    search: search.trim(),
    limit: String(limit),
  })
  const envelope = await apiRequest<unknown>(
    `/api/v1/exam-registrations/students/lookup?${params.toString()}`,
    { signal },
  )
  if (!Array.isArray(envelope.data)) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format pencarian santri ujian tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return envelope.data.map((raw) => {
    if (
      !isObject(raw) ||
      typeof raw.id !== 'string' ||
      typeof raw.nis !== 'string' ||
      typeof raw.name !== 'string' ||
      typeof raw.dormitoryId !== 'string' ||
      typeof raw.dormitoryName !== 'string' ||
      !isNullableString(raw.className) ||
      !isNullableString(raw.trackId) ||
      !isNullableString(raw.trackName) ||
      (raw.groupScope !== 'PUTRA' && raw.groupScope !== 'PUTRI')
    ) {
      throw new ApiClientError({
        status: 502,
        code: 'INVALID_RESPONSE',
        message: 'Format kandidat santri ujian tidak valid.',
        requestId: envelope.meta.requestId,
      })
    }
    return {
      id: raw.id,
      nis: raw.nis,
      name: raw.name,
      dormitoryId: raw.dormitoryId,
      dormitoryName: raw.dormitoryName,
      className: raw.className,
      trackId: raw.trackId,
      trackName: raw.trackName,
      groupScope: raw.groupScope,
    }
  })
}

export async function lookupExamSksVersions(
  query: { search?: string; trackId?: string; limit?: number },
  signal?: AbortSignal,
): Promise<ExamSksLookupItem[]> {
  const params = new URLSearchParams()
  if (query.search?.trim()) params.set('search', query.search.trim())
  if (query.trackId) params.set('trackId', query.trackId)
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  const envelope = await apiRequest<unknown>(
    `/api/v1/exam-registrations/sks-versions/lookup?${params.toString()}`,
    { signal },
  )
  if (!Array.isArray(envelope.data)) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format pencarian versi SKS tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return envelope.data.map((raw) => {
    if (
      !isObject(raw) ||
      typeof raw.id !== 'string' ||
      typeof raw.name !== 'string' ||
      !isNullableString(raw.sksKey) ||
      typeof raw.passingGrade !== 'number' ||
      typeof raw.trackId !== 'string' ||
      typeof raw.trackName !== 'string'
    ) {
      throw new ApiClientError({
        status: 502,
        code: 'INVALID_RESPONSE',
        message: 'Format kandidat versi SKS tidak valid.',
        requestId: envelope.meta.requestId,
      })
    }
    return {
      id: raw.id,
      name: raw.name,
      sksKey: raw.sksKey,
      passingGrade: raw.passingGrade,
      trackId: raw.trackId,
      trackName: raw.trackName,
    }
  })
}

export async function createExamRegistration(
  payload: CreateExamRegistrationRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<ExamRegistration>> {
  const envelope = await apiRequest<unknown>('/api/v1/exam-registrations', {
    method: 'POST',
    body: payload,
    signal,
  })
  return {
    data: parseRegistration(envelope.data, envelope.meta.requestId),
    meta: envelope.meta,
  }
}

export async function cancelExamRegistration(
  registrationId: string,
  payload: CancelExamRegistrationRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<ExamRegistration>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/exam-registrations/${encodeURIComponent(registrationId)}/cancel`,
    { method: 'POST', body: payload, signal },
  )
  return {
    data: parseRegistration(envelope.data, envelope.meta.requestId),
    meta: envelope.meta,
  }
}

export async function upsertExamResult(
  registrationId: string,
  payload: UpsertExamResultRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<ExamRegistration>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/exam-registrations/${encodeURIComponent(registrationId)}/result`,
    { method: 'PUT', body: payload, signal },
  )
  return {
    data: parseRegistration(envelope.data, envelope.meta.requestId),
    meta: envelope.meta,
  }
}

export async function fetchStudentAcademicProgress(
  studentId: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<StudentAcademicProgress>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/students/${encodeURIComponent(studentId)}/academic-progress`,
    { signal },
  )
  const raw = envelope.data
  const requestId = envelope.meta.requestId
  if (
    !isObject(raw) ||
    typeof raw.studentId !== 'string' ||
    typeof raw.studentName !== 'string' ||
    typeof raw.studentNis !== 'string' ||
    (raw.groupScope !== 'PUTRA' && raw.groupScope !== 'PUTRI') ||
    !isNullableString(raw.dormitoryName) ||
    !isNullableString(raw.className) ||
    !isNullableString(raw.trackId) ||
    !isNullableString(raw.trackName) ||
    typeof raw.totalTrackSks !== 'number' ||
    typeof raw.passedTrackSks !== 'number' ||
    typeof raw.completionPercent !== 'number' ||
    !Array.isArray(raw.trackItems) ||
    !Array.isArray(raw.recentRegistrations)
  ) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format progres SKS santri dari server tidak valid.',
      requestId,
    })
  }
  return {
    data: {
      studentId: raw.studentId,
      studentName: raw.studentName,
      studentNis: raw.studentNis,
      groupScope: raw.groupScope,
      dormitoryName: raw.dormitoryName,
      className: raw.className,
      trackId: raw.trackId,
      trackName: raw.trackName,
      totalTrackSks: raw.totalTrackSks,
      passedTrackSks: raw.passedTrackSks,
      completionPercent: raw.completionPercent,
      trackItems: raw.trackItems.map((i) => parseTrackItem(i, requestId)),
      recentRegistrations: raw.recentRegistrations.map((r) =>
        parseRegistration(r, requestId),
      ),
    },
    meta: envelope.meta,
  }
}
