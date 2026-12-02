import {
  ApiClientError,
  apiRequest,
  type ApiPaginationMeta,
  type ApiSuccessEnvelope,
} from '@/lib/api-client'
import type { components, operations } from '@/lib/api.generated'

export type AcademicLabel = components['schemas']['AcademicLabel']
export type AcademicClass = components['schemas']['AcademicClass']
export type Student = components['schemas']['Student']
export type StudentStatus = Student['status']
export type StudentGroupScope = Student['groupScope']
export type StudentListQuery = NonNullable<
  operations['listStudents']['parameters']['query']
>

export interface PaginatedStudentList {
  items: Student[]
  pagination: ApiPaginationMeta
  requestId: string
}

const VALID_GROUP_SCOPES = new Set<StudentGroupScope>(['PUTRA', 'PUTRI'])
const VALID_STATUSES = new Set<StudentStatus>([
  'ACTIVE',
  'INACTIVE',
  'TRANSFERRED',
  'GRADUATED',
])

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseAcademicLabel(raw: unknown): AcademicLabel {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    raw.id.trim().length === 0 ||
    typeof raw.name !== 'string' ||
    raw.name.trim().length === 0
  ) {
    throw new Error('Invalid AcademicLabel')
  }
  return {
    id: raw.id,
    name: raw.name,
  }
}

function parseAcademicClass(raw: unknown): AcademicClass {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    raw.id.trim().length === 0 ||
    typeof raw.name !== 'string' ||
    raw.name.trim().length === 0
  ) {
    throw new Error('Invalid AcademicClass')
  }
  return {
    id: raw.id,
    name: raw.name,
    track: parseAcademicLabel(raw.track),
  }
}

function parseStudent(raw: unknown, requestId: string): Student {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.nis !== 'string' ||
    !raw.nis ||
    !(raw.externalMemberId === null || typeof raw.externalMemberId === 'string') ||
    typeof raw.name !== 'string' ||
    !raw.name ||
    typeof raw.groupScope !== 'string' ||
    !VALID_GROUP_SCOPES.has(raw.groupScope as StudentGroupScope) ||
    typeof raw.status !== 'string' ||
    !VALID_STATUSES.has(raw.status as StudentStatus)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data santri tidak valid.',
      requestId,
    })
  }

  let dormitory: AcademicLabel | null = null
  let academicClass: AcademicClass | null = null
  try {
    dormitory =
      raw.dormitory === null || raw.dormitory === undefined
        ? null
        : parseAcademicLabel(raw.dormitory)
    academicClass =
      raw.class === null || raw.class === undefined
        ? null
        : parseAcademicClass(raw.class)
  } catch {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data asrama atau kelas santri tidak valid.',
      requestId,
    })
  }

  return {
    id: raw.id,
    nis: raw.nis,
    externalMemberId: raw.externalMemberId,
    name: raw.name,
    groupScope: raw.groupScope as StudentGroupScope,
    status: raw.status as StudentStatus,
    dormitory,
    class: academicClass,
  }
}

export function buildStudentsQueryPath(query: StudentListQuery = {}): string {
  const params = new URLSearchParams()
  if (query.page !== undefined) {
    params.set('page', String(query.page))
  }
  if (query.limit !== undefined) {
    params.set('limit', String(query.limit))
  }
  const trimmedSearch = query.search?.trim() ?? ''
  if (trimmedSearch.length > 0) {
    params.set('search', trimmedSearch)
  }
  if (query.status) {
    params.set('status', query.status)
  }
  if (query.dormitoryId) {
    params.set('dormitoryId', query.dormitoryId)
  }
  const qs = params.toString()
  return qs ? `/api/v1/students?${qs}` : '/api/v1/students'
}

export async function fetchStudentsList(
  query: StudentListQuery = {},
  signal?: AbortSignal,
): Promise<PaginatedStudentList> {
  const path = buildStudentsQueryPath(query)
  const envelope = await apiRequest<unknown>(path, { signal })
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar santri atau pagination tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  const items = envelope.data.map((item) =>
    parseStudent(item, envelope.meta.requestId),
  )
  return {
    items,
    pagination: envelope.meta.pagination,
    requestId: envelope.meta.requestId,
  }
}

export async function fetchStudentDetail(
  id: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<Student>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/students/${encodeURIComponent(id)}`,
    { signal },
  )
  const student = parseStudent(envelope.data, envelope.meta.requestId)
  return {
    data: student,
    meta: { requestId: envelope.meta.requestId },
  }
}
