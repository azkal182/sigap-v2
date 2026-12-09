import {
  ApiClientError,
  apiRequest,
  type ApiPaginationMeta,
  type ApiSuccessEnvelope,
} from '@/lib/api-client'
import type { components, operations } from '@/lib/api.generated'

export type HealthVisit = components['schemas']['HealthVisit']
export type HealthStudentLookupItem =
  components['schemas']['HealthStudentLookupItem']
export type HealthVisitListQuery = NonNullable<
  operations['listHealthVisits']['parameters']['query']
>
export type CreateHealthVisitRequest =
  components['schemas']['CreateHealthVisitRequest']
export type ReturnHealthVisitRequest =
  components['schemas']['ReturnHealthVisitRequest']
export type CorrectHealthVisitRequest =
  components['schemas']['CorrectHealthVisitRequest']

export interface PaginatedHealthVisits {
  items: HealthVisit[]
  pagination: ApiPaginationMeta
  requestId: string
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function parseHealthVisit(raw: unknown, requestId: string): HealthVisit {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    typeof raw.studentId !== 'string' ||
    typeof raw.studentName !== 'string' ||
    typeof raw.studentNis !== 'string' ||
    typeof raw.dormitoryId !== 'string' ||
    typeof raw.dormitoryName !== 'string' ||
    (raw.groupScope !== 'PUTRA' && raw.groupScope !== 'PUTRI') ||
    typeof raw.arrivedAt !== 'string' ||
    !isNullableString(raw.returnedAt) ||
    typeof raw.isInpatient !== 'boolean' ||
    typeof raw.complaint !== 'string' ||
    !isNullableString(raw.careNote) ||
    (raw.source !== 'OPERATIONAL' && raw.source !== 'LEGACY') ||
    !isNullableString(raw.legacyPermitId) ||
    typeof raw.revision !== 'number'
  ) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format data kunjungan UKS dari server tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    studentId: raw.studentId,
    studentName: raw.studentName,
    studentNis: raw.studentNis,
    dormitoryId: raw.dormitoryId,
    dormitoryName: raw.dormitoryName,
    groupScope: raw.groupScope,
    arrivedAt: raw.arrivedAt,
    returnedAt: raw.returnedAt,
    isInpatient: raw.isInpatient,
    complaint: raw.complaint,
    careNote: raw.careNote,
    source: raw.source,
    legacyPermitId: raw.legacyPermitId,
    revision: raw.revision,
  }
}

export async function fetchHealthVisits(
  query: HealthVisitListQuery = {},
  signal?: AbortSignal,
): Promise<PaginatedHealthVisits> {
  const params = new URLSearchParams()
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  if (query.state) params.set('state', query.state)
  if (query.source) params.set('source', query.source)
  if (query.dormitoryId) params.set('dormitoryId', query.dormitoryId)
  if (query.studentId) params.set('studentId', query.studentId)
  if (query.search) params.set('search', query.search)
  const qs = params.toString()
  const path = qs ? `/api/v1/health/visits?${qs}` : '/api/v1/health/visits'
  const envelope = await apiRequest<unknown>(path, { signal })
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar kunjungan UKS tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    items: envelope.data.map((item) =>
      parseHealthVisit(item, envelope.meta.requestId),
    ),
    pagination: envelope.meta.pagination,
    requestId: envelope.meta.requestId,
  }
}

export async function lookupHealthStudents(
  search: string,
  limit = 15,
  signal?: AbortSignal,
): Promise<HealthStudentLookupItem[]> {
  const params = new URLSearchParams({
    search: search.trim(),
    limit: String(limit),
  })
  const envelope = await apiRequest<unknown>(
    `/api/v1/health/students/lookup?${params.toString()}`,
    { signal },
  )
  if (!Array.isArray(envelope.data)) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format hasil pencarian santri tidak valid.',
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
      (raw.groupScope !== 'PUTRA' && raw.groupScope !== 'PUTRI') ||
      typeof raw.hasActiveHealthVisit !== 'boolean'
    ) {
      throw new ApiClientError({
        status: 502,
        code: 'INVALID_RESPONSE',
        message: 'Format kandidat santri tidak valid.',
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
      groupScope: raw.groupScope,
      hasActiveHealthVisit: raw.hasActiveHealthVisit,
    }
  })
}

export async function createHealthVisit(
  payload: CreateHealthVisitRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<HealthVisit>> {
  const envelope = await apiRequest<unknown>('/api/v1/health/visits', {
    method: 'POST',
    body: payload,
    signal,
  })
  return {
    data: parseHealthVisit(envelope.data, envelope.meta.requestId),
    meta: envelope.meta,
  }
}

export async function recordHealthVisitReturn(
  visitId: string,
  payload: ReturnHealthVisitRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<HealthVisit>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/health/visits/${encodeURIComponent(visitId)}/return`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
  return {
    data: parseHealthVisit(envelope.data, envelope.meta.requestId),
    meta: envelope.meta,
  }
}

export async function correctHealthVisit(
  visitId: string,
  payload: CorrectHealthVisitRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<HealthVisit>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/health/visits/${encodeURIComponent(visitId)}`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  )
  return {
    data: parseHealthVisit(envelope.data, envelope.meta.requestId),
    meta: envelope.meta,
  }
}
