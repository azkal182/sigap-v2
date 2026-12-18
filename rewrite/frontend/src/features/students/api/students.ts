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
export type StudentHistoryQuery = NonNullable<
  operations['listStudentHistory']['parameters']['query']
>
export type StudentHistoryEvent = components['schemas']['StudentHistoryEvent']
export type StudentHistoryKind = StudentHistoryEvent['kind']
export type StudentHistoryTimeBasis = StudentHistoryEvent['timeBasis']
export type StudentPlacementOptions =
  components['schemas']['StudentPlacementOptionsResponse']['data']
export type StudentPlacementDormitory =
  StudentPlacementOptions['dormitories'][number]
export type StudentPlacementClass = StudentPlacementOptions['classes'][number]
export type MemberSearchRequest = components['schemas']['MemberSearchRequest']
export type ExternalMember =
  components['schemas']['MemberSearchResponse']['data'][number]
export type CreateStudentRequest = components['schemas']['CreateStudentRequest']
export type CreateStudentResult =
  components['schemas']['CreateStudentResponse']['data']
export type PlaceStudentRequest = components['schemas']['PlaceStudentRequest']
export type ExitStudentRequest = components['schemas']['ExitStudentRequest']
export type StudentExitType = ExitStudentRequest['exitType']
export type UpdateStudentExternalMemberRequest = NonNullable<
  operations['updateStudentExternalMember']['requestBody']
>['content']['application/json']
export type UpdateStudentResult =
  components['schemas']['UpdateStudentResponse']['data']

export interface PaginatedStudentList {
  items: Student[]
  pagination: ApiPaginationMeta
  requestId: string
}

export interface PaginatedStudentHistory {
  items: StudentHistoryEvent[]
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
const VALID_HISTORY_KINDS = new Set<StudentHistoryKind>([
  'class',
  'dormitory',
  'lifecycle',
  'legacyExit',
])
const VALID_TIME_BASES = new Set<StudentHistoryTimeBasis>([
  'LEGACY_UNKNOWN',
  'ASIA_JAKARTA',
])

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isOptionalNullableString(
  value: unknown,
): value is string | null | undefined {
  return value === undefined || value === null || typeof value === 'string'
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
    !isNullableString(raw.externalMemberId) ||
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

function parsePlacementDormitory(
  raw: unknown,
  requestId: string,
): StudentPlacementDormitory {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.name !== 'string' ||
    !raw.name ||
    typeof raw.groupScope !== 'string' ||
    !VALID_GROUP_SCOPES.has(raw.groupScope as StudentGroupScope)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format opsi asrama penempatan tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    name: raw.name,
    groupScope: raw.groupScope as StudentGroupScope,
  }
}

function parsePlacementClass(
  raw: unknown,
  requestId: string,
): StudentPlacementClass {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.name !== 'string' ||
    !raw.name ||
    typeof raw.dormitoryId !== 'string' ||
    !raw.dormitoryId ||
    typeof raw.trackId !== 'string' ||
    !raw.trackId ||
    typeof raw.trackName !== 'string' ||
    !raw.trackName
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format opsi kelas penempatan tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    name: raw.name,
    dormitoryId: raw.dormitoryId,
    trackId: raw.trackId,
    trackName: raw.trackName,
  }
}

function parseExternalMember(raw: unknown, requestId: string): ExternalMember {
  if (
    !isObject(raw) ||
    typeof raw.memberId !== 'string' ||
    !raw.memberId ||
    !isNullableString(raw.nis) ||
    typeof raw.name !== 'string' ||
    !raw.name ||
    typeof raw.groupScope !== 'string' ||
    !VALID_GROUP_SCOPES.has(raw.groupScope as StudentGroupScope)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format hasil pencarian anggota tidak valid.',
      requestId,
    })
  }
  return {
    memberId: raw.memberId,
    nis: raw.nis,
    name: raw.name,
    groupScope: raw.groupScope as StudentGroupScope,
  }
}

function parseHistoryEvent(
  raw: unknown,
  requestId: string,
): StudentHistoryEvent {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.kind !== 'string' ||
    !VALID_HISTORY_KINDS.has(raw.kind as StudentHistoryKind) ||
    !isNullableString(raw.startAt) ||
    !isNullableString(raw.endAt) ||
    typeof raw.timeBasis !== 'string' ||
    !VALID_TIME_BASES.has(raw.timeBasis as StudentHistoryTimeBasis) ||
    !(
      raw.endTimeBasis === null ||
      (typeof raw.endTimeBasis === 'string' &&
        VALID_TIME_BASES.has(raw.endTimeBasis as StudentHistoryTimeBasis))
    ) ||
    typeof raw.status !== 'string' ||
    !raw.status ||
    !isNullableString(raw.classId) ||
    !isNullableString(raw.dormitoryId) ||
    !isNullableString(raw.className) ||
    !isNullableString(raw.teacherName) ||
    !isNullableString(raw.dormitoryName) ||
    !isNullableString(raw.trackName) ||
    !(
      raw.score === null ||
      (typeof raw.score === 'number' && Number.isFinite(raw.score))
    ) ||
    !isOptionalNullableString(raw.reason) ||
    !isOptionalNullableString(raw.notes)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format riwayat santri tidak valid.',
      requestId,
    })
  }

  return {
    id: raw.id,
    kind: raw.kind as StudentHistoryKind,
    startAt: raw.startAt,
    endAt: raw.endAt,
    timeBasis: raw.timeBasis as StudentHistoryTimeBasis,
    endTimeBasis: raw.endTimeBasis as StudentHistoryTimeBasis | null,
    status: raw.status,
    classId: raw.classId,
    dormitoryId: raw.dormitoryId,
    className: raw.className,
    teacherName: raw.teacherName,
    dormitoryName: raw.dormitoryName,
    trackName: raw.trackName,
    score: raw.score,
    ...(raw.reason !== undefined ? { reason: raw.reason } : {}),
    ...(raw.notes !== undefined ? { notes: raw.notes } : {}),
  }
}

function parseUpdatedResult(
  raw: unknown,
  requestId: string,
): UpdateStudentResult {
  if (!isObject(raw) || raw.updated !== true) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format respons pembaruan santri tidak valid.',
      requestId,
    })
  }
  return { updated: true }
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

export function buildStudentHistoryQueryPath(
  id: string,
  query: StudentHistoryQuery = {},
): string {
  const params = new URLSearchParams()
  if (query.page !== undefined) {
    params.set('page', String(query.page))
  }
  if (query.limit !== undefined) {
    params.set('limit', String(query.limit))
  }
  const qs = params.toString()
  const base = `/api/v1/students/${encodeURIComponent(id)}/history`
  return qs ? `${base}?${qs}` : base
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

export async function fetchStudentHistory(
  id: string,
  query: StudentHistoryQuery = {},
  signal?: AbortSignal,
): Promise<PaginatedStudentHistory> {
  const path = buildStudentHistoryQueryPath(id, query)
  const envelope = await apiRequest<unknown>(path, { signal })
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format riwayat santri atau pagination tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  const items = envelope.data.map((item) =>
    parseHistoryEvent(item, envelope.meta.requestId),
  )
  return {
    items,
    pagination: envelope.meta.pagination,
    requestId: envelope.meta.requestId,
  }
}

export async function fetchStudentPlacementOptions(
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<StudentPlacementOptions>> {
  const envelope = await apiRequest<unknown>(
    '/api/v1/student-placement-options',
    { signal },
  )
  if (
    !isObject(envelope.data) ||
    !Array.isArray(envelope.data.dormitories) ||
    !Array.isArray(envelope.data.classes)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format katalog penempatan santri tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }

  return {
    data: {
      dormitories: envelope.data.dormitories.map((item) =>
        parsePlacementDormitory(item, envelope.meta.requestId),
      ),
      classes: envelope.data.classes.map((item) =>
        parsePlacementClass(item, envelope.meta.requestId),
      ),
    },
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function searchExternalMembers(
  payload: MemberSearchRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<ExternalMember[]>> {
  const envelope = await apiRequest<unknown>('/api/v1/external-members/search', {
    method: 'POST',
    body: payload,
    signal,
  })
  if (!Array.isArray(envelope.data)) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format respons pencarian anggota tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    data: envelope.data.map((item) =>
      parseExternalMember(item, envelope.meta.requestId),
    ),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function createStudent(
  payload: CreateStudentRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<CreateStudentResult>> {
  const envelope = await apiRequest<unknown>('/api/v1/students', {
    method: 'POST',
    body: payload,
    signal,
  })
  if (
    !isObject(envelope.data) ||
    typeof envelope.data.id !== 'string' ||
    !envelope.data.id
  ) {
    throw new ApiClientError({
      status: 201,
      code: 'INVALID_RESPONSE',
      message: 'Format respons pembuatan santri tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    data: { id: envelope.data.id },
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function refreshStudentIdentity(
  id: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<UpdateStudentResult>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/students/${encodeURIComponent(id)}/refresh-identity`,
    {
      method: 'POST',
      signal,
    },
  )
  return {
    data: parseUpdatedResult(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function assignStudentPlacement(
  id: string,
  payload: PlaceStudentRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<UpdateStudentResult>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/students/${encodeURIComponent(id)}/placement`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
  return {
    data: parseUpdatedResult(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function exitStudent(
  id: string,
  payload: ExitStudentRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<UpdateStudentResult>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/students/${encodeURIComponent(id)}/exit`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
  return {
    data: parseUpdatedResult(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function reactivateStudent(
  id: string,
  payload: PlaceStudentRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<UpdateStudentResult>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/students/${encodeURIComponent(id)}/reactivate`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
  return {
    data: parseUpdatedResult(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function updateStudentExternalMember(
  id: string,
  payload: UpdateStudentExternalMemberRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<UpdateStudentResult>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/students/${encodeURIComponent(id)}/external-member`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  )
  return {
    data: parseUpdatedResult(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}
