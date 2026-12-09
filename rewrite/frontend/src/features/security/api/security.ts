import {
  ApiClientError,
  apiRequest,
  type ApiPaginationMeta,
  type ApiSuccessEnvelope,
} from '@/lib/api-client'
import type { components, operations } from '@/lib/api.generated'

export type SecurityGatePass = components['schemas']['SecurityGatePass']
export type SecurityStudentLookupItem =
  components['schemas']['SecurityStudentLookupItem']
export type SecurityGateListQuery = NonNullable<
  operations['listSecurityGatePasses']['parameters']['query']
>
export type RecordSecurityDepartureRequest =
  components['schemas']['RecordSecurityDepartureRequest']
export type RecordSecurityReturnRequest =
  components['schemas']['RecordSecurityReturnRequest']
export type ExtendSecurityGatePassRequest =
  components['schemas']['ExtendSecurityGatePassRequest']
export type CorrectSecurityGatePassRequest =
  components['schemas']['CorrectSecurityGatePassRequest']

export interface PaginatedSecurityGatePasses {
  items: SecurityGatePass[]
  pagination: ApiPaginationMeta
  requestId: string
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function parseGatePass(raw: unknown, requestId: string): SecurityGatePass {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    typeof raw.studentId !== 'string' ||
    typeof raw.studentName !== 'string' ||
    typeof raw.studentNis !== 'string' ||
    typeof raw.dormitoryId !== 'string' ||
    typeof raw.dormitoryName !== 'string' ||
    (raw.groupScope !== 'PUTRA' && raw.groupScope !== 'PUTRI') ||
    typeof raw.departedAt !== 'string' ||
    !isNullableString(raw.expectedReturnAt) ||
    !isNullableString(raw.returnedAt) ||
    typeof raw.isOverdue !== 'boolean' ||
    typeof raw.destination !== 'string' ||
    !isNullableString(raw.note) ||
    (raw.source !== 'OPERATIONAL' && raw.source !== 'LEGACY') ||
    !isNullableString(raw.legacyPermitId) ||
    typeof raw.revision !== 'number'
  ) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format data catatan keamanan dari server tidak valid.',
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
    departedAt: raw.departedAt,
    expectedReturnAt: raw.expectedReturnAt,
    returnedAt: raw.returnedAt,
    isOverdue: raw.isOverdue,
    destination: raw.destination,
    note: raw.note,
    source: raw.source,
    legacyPermitId: raw.legacyPermitId,
    revision: raw.revision,
  }
}

export async function fetchSecurityGatePasses(
  query: SecurityGateListQuery = {},
  signal?: AbortSignal,
): Promise<PaginatedSecurityGatePasses> {
  const params = new URLSearchParams()
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  if (query.state) params.set('state', query.state)
  if (query.source) params.set('source', query.source)
  if (query.dormitoryId) params.set('dormitoryId', query.dormitoryId)
  if (query.studentId) params.set('studentId', query.studentId)
  if (query.search) params.set('search', query.search)
  const qs = params.toString()
  const path = qs
    ? `/api/v1/security/gate-passes?${qs}`
    : '/api/v1/security/gate-passes'
  const envelope = await apiRequest<unknown>(path, { signal })
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar keamanan keluar-kembali tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    items: envelope.data.map((item) =>
      parseGatePass(item, envelope.meta.requestId),
    ),
    pagination: envelope.meta.pagination,
    requestId: envelope.meta.requestId,
  }
}

export async function lookupSecurityStudents(
  search: string,
  limit = 15,
  signal?: AbortSignal,
): Promise<SecurityStudentLookupItem[]> {
  const params = new URLSearchParams({
    search: search.trim(),
    limit: String(limit),
  })
  const envelope = await apiRequest<unknown>(
    `/api/v1/security/students/lookup?${params.toString()}`,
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
      typeof raw.hasActiveGatePass !== 'boolean'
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
      hasActiveGatePass: raw.hasActiveGatePass,
    }
  })
}

export async function recordSecurityDeparture(
  payload: RecordSecurityDepartureRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<SecurityGatePass>> {
  const envelope = await apiRequest<unknown>('/api/v1/security/gate-passes', {
    method: 'POST',
    body: payload,
    signal,
  })
  return {
    data: parseGatePass(envelope.data, envelope.meta.requestId),
    meta: envelope.meta,
  }
}

export async function recordSecurityReturn(
  passId: string,
  payload: RecordSecurityReturnRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<SecurityGatePass>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/security/gate-passes/${encodeURIComponent(passId)}/return`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
  return {
    data: parseGatePass(envelope.data, envelope.meta.requestId),
    meta: envelope.meta,
  }
}

export async function extendSecurityGatePass(
  passId: string,
  payload: ExtendSecurityGatePassRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<SecurityGatePass>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/security/gate-passes/${encodeURIComponent(passId)}/extend`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
  return {
    data: parseGatePass(envelope.data, envelope.meta.requestId),
    meta: envelope.meta,
  }
}

export async function correctSecurityGatePass(
  passId: string,
  payload: CorrectSecurityGatePassRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<SecurityGatePass>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/security/gate-passes/${encodeURIComponent(passId)}`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  )
  return {
    data: parseGatePass(envelope.data, envelope.meta.requestId),
    meta: envelope.meta,
  }
}
