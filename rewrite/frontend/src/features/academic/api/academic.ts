import {
  ApiClientError,
  apiRequest,
  type ApiPaginationMeta,
  type ApiSuccessEnvelope,
} from '@/lib/api-client'
import type { components, operations } from '@/lib/api.generated'

export type AcademicGroupScope =
  components['schemas']['DormitoryResponse']['data']['groupScope']
export type DormitoryItem = components['schemas']['DormitoryResponse']['data']
export type DormitoryListItem =
  components['schemas']['DormitoryListResponse']['data'][number]
export type DormitoryListQuery = NonNullable<
  operations['listDormitories']['parameters']['query']
>
export type CreateDormitoryRequest =
  operations['createDormitory']['requestBody']['content']['application/json']
export type UpdateDormitoryRequest =
  operations['updateDormitory']['requestBody']['content']['application/json']

export type AcademicStructure =
  components['schemas']['AcademicStructureResponse']['data']
export type AvailableTrackItem = components['schemas']['AvailableTrackItem']
export type AcademicStructureTrack =
  components['schemas']['AcademicStructureTrack']
export type AcademicStructureClass = AcademicStructureTrack['classes'][number]
export type AcademicStructureSubject =
  AcademicStructureTrack['subjects'][number]
export type AcademicStructureSks = AcademicStructureTrack['sks'][number]
export type AcademicTimeBasis = AcademicStructureSks['timeBasis']

export type CreateTrackRequest =
  operations['createAcademicTrack']['requestBody']['content']['application/json']
export type UpdateTrackRequest =
  operations['updateAcademicTrack']['requestBody']['content']['application/json']
export type AttachTrackRequest =
  operations['attachTrackToDormitory']['requestBody']['content']['application/json']
export type ReorderTrackRequest =
  operations['reorderTrackInDormitory']['requestBody']['content']['application/json']

export type CreateClassRequest =
  operations['createAcademicClass']['requestBody']['content']['application/json']
export type UpdateClassRequest =
  operations['updateAcademicClass']['requestBody']['content']['application/json']

export type CreateSubjectRequest =
  operations['createAcademicSubject']['requestBody']['content']['application/json']
export type UpdateSubjectRequest =
  operations['updateAcademicSubject']['requestBody']['content']['application/json']

export type CreateSksRequest =
  operations['createAcademicSks']['requestBody']['content']['application/json']
export type CreateSksVersionRequest =
  operations['createAcademicSksVersion']['requestBody']['content']['application/json']

export type SksReconciliationItem =
  components['schemas']['SksReconciliationResponse']['data'][number]
export type SksReconciliationQuery = NonNullable<
  operations['listSksReconciliation']['parameters']['query']
>

export type TransferStudentsRequest =
  operations['transferStudents']['requestBody']['content']['application/json']
export type PromoteStudentsRequest =
  operations['promoteStudents']['requestBody']['content']['application/json']
export type MoveStudentsDormitoryRequest =
  operations['moveStudentsDormitory']['requestBody']['content']['application/json']

export interface PaginatedDormitories {
  items: DormitoryListItem[]
  pagination: ApiPaginationMeta
  requestId: string
}

export interface PaginatedSksReconciliation {
  items: SksReconciliationItem[]
  pagination: ApiPaginationMeta
  requestId: string
}

const VALID_GROUPS = new Set<AcademicGroupScope>(['PUTRA', 'PUTRI'])
const VALID_TIME_BASES = new Set<AcademicTimeBasis>([
  'LEGACY_UNKNOWN',
  'ASIA_JAKARTA',
])

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function isNullableNumber(value: unknown): value is number | null {
  return (
    value === null || (typeof value === 'number' && Number.isFinite(value))
  )
}

function isNullableBoolean(value: unknown): value is boolean | null {
  return value === null || typeof value === 'boolean'
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function parseDormitory(raw: unknown, requestId: string): DormitoryItem {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.name !== 'string' ||
    !raw.name ||
    typeof raw.groupScope !== 'string' ||
    !VALID_GROUPS.has(raw.groupScope as AcademicGroupScope) ||
    !isNullableNumber(raw.level)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data asrama tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    name: raw.name,
    groupScope: raw.groupScope as AcademicGroupScope,
    level: raw.level,
  }
}

function parseDormitoryListItem(
  raw: unknown,
  requestId: string,
): DormitoryListItem {
  const base = parseDormitory(raw, requestId)
  if (
    !isObject(raw) ||
    !isNonNegativeInteger(raw.trackCount) ||
    !isNonNegativeInteger(raw.activeClassCount) ||
    !isNonNegativeInteger(raw.activeStudentCount)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format ringkasan daftar asrama tidak valid.',
      requestId,
    })
  }
  return {
    ...base,
    trackCount: raw.trackCount,
    activeClassCount: raw.activeClassCount,
    activeStudentCount: raw.activeStudentCount,
  }
}

function parseStructureClass(
  raw: unknown,
  requestId: string,
): AcademicStructureClass {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.name !== 'string' ||
    !raw.name ||
    !isNullableBoolean(raw.active) ||
    !isNullableString(raw.teacherName) ||
    !isNullableString(raw.homeroomTeacherId) ||
    !isNullableString(raw.homeroomTeacherName)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data kelas dalam struktur tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    name: raw.name,
    active: raw.active,
    teacherName: raw.teacherName,
    homeroomTeacherId: raw.homeroomTeacherId,
    homeroomTeacherName: raw.homeroomTeacherName,
  }
}

function parseStructureSubject(
  raw: unknown,
  requestId: string,
): AcademicStructureSubject {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.name !== 'string' ||
    !raw.name
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data mata pelajaran tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    name: raw.name,
  }
}

function parseStructureSks(
  raw: unknown,
  requestId: string,
): AcademicStructureSks {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.name !== 'string' ||
    !raw.name ||
    !isNullableString(raw.sksKey) ||
    !isNullableNumber(raw.passingGrade) ||
    typeof raw.validFrom !== 'string' ||
    !raw.validFrom ||
    !isNullableString(raw.validTo) ||
    !isNullableString(raw.deletedAt) ||
    !(
      raw.deletedTimeBasis === null ||
      (typeof raw.deletedTimeBasis === 'string' &&
        VALID_TIME_BASES.has(raw.deletedTimeBasis as AcademicTimeBasis))
    ) ||
    typeof raw.timeBasis !== 'string' ||
    !VALID_TIME_BASES.has(raw.timeBasis as AcademicTimeBasis) ||
    typeof raw.invalidInterval !== 'boolean'
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data SKS tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    name: raw.name,
    sksKey: raw.sksKey,
    passingGrade: raw.passingGrade,
    validFrom: raw.validFrom,
    validTo: raw.validTo,
    deletedAt: raw.deletedAt,
    deletedTimeBasis: raw.deletedTimeBasis as AcademicTimeBasis | null,
    timeBasis: raw.timeBasis as AcademicTimeBasis,
    invalidInterval: raw.invalidInterval,
  }
}

function parseStructureTrack(
  raw: unknown,
  requestId: string,
): AcademicStructureTrack {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.name !== 'string' ||
    !raw.name ||
    !isNullableNumber(raw.targetDays) ||
    !isNullableNumber(raw.level) ||
    typeof raw.dormitoryLevel !== 'number' ||
    !Number.isFinite(raw.dormitoryLevel) ||
    !Array.isArray(raw.classes) ||
    !Array.isArray(raw.subjects) ||
    !Array.isArray(raw.sks)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data fan dalam struktur asrama tidak valid.',
      requestId,
    })
  }

  return {
    id: raw.id,
    name: raw.name,
    targetDays: raw.targetDays,
    level: raw.level,
    dormitoryLevel: raw.dormitoryLevel,
    classes: raw.classes.map((item) => parseStructureClass(item, requestId)),
    subjects: raw.subjects.map((item) =>
      parseStructureSubject(item, requestId),
    ),
    sks: raw.sks.map((item) => parseStructureSks(item, requestId)),
  }
}

function parseSksReconciliationItem(
  raw: unknown,
  requestId: string,
): SksReconciliationItem {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    !isNullableString(raw.trackId) ||
    typeof raw.name !== 'string' ||
    !raw.name ||
    !isNullableString(raw.sksKey) ||
    typeof raw.validFrom !== 'string' ||
    !raw.validFrom ||
    !isNullableString(raw.validTo) ||
    typeof raw.timeBasis !== 'string' ||
    !VALID_TIME_BASES.has(raw.timeBasis as AcademicTimeBasis) ||
    typeof raw.invalidInterval !== 'boolean' ||
    typeof raw.missingTrack !== 'boolean' ||
    typeof raw.missingKey !== 'boolean'
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data rekonsiliasi SKS tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    trackId: raw.trackId,
    name: raw.name,
    sksKey: raw.sksKey,
    validFrom: raw.validFrom,
    validTo: raw.validTo,
    timeBasis: raw.timeBasis as AcademicTimeBasis,
    invalidInterval: raw.invalidInterval,
    missingTrack: raw.missingTrack,
    missingKey: raw.missingKey,
  }
}

function parseCreatedId(raw: unknown, requestId: string): { id: string } {
  if (!isObject(raw) || typeof raw.id !== 'string' || !raw.id) {
    throw new ApiClientError({
      status: 201,
      code: 'INVALID_RESPONSE',
      message: 'Format respons pembuatan data tidak valid.',
      requestId,
    })
  }
  return { id: raw.id }
}

function parseUpdatedFlag(
  raw: unknown,
  requestId: string,
): { updated: true } {
  if (!isObject(raw) || raw.updated !== true) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format respons pembaruan data tidak valid.',
      requestId,
    })
  }
  return { updated: true }
}

function buildListQueryString(query: {
  page?: number
  limit?: number
  search?: string
  groupScope?: AcademicGroupScope
}): string {
  const params = new URLSearchParams()
  if (query.page !== undefined) {
    params.set('page', String(query.page))
  }
  if (query.limit !== undefined) {
    params.set('limit', String(query.limit))
  }
  const trimmed = query.search?.trim() ?? ''
  if (trimmed.length > 0) {
    params.set('search', trimmed)
  }
  if (query.groupScope !== undefined) {
    params.set('groupScope', query.groupScope)
  }
  return params.toString()
}

export async function fetchDormitoriesList(
  query: DormitoryListQuery = {},
  signal?: AbortSignal,
): Promise<PaginatedDormitories> {
  const qs = buildListQueryString(query)
  const path = qs ? `/api/v1/dormitories?${qs}` : '/api/v1/dormitories'
  const envelope = await apiRequest<unknown>(path, { signal })
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar asrama atau pagination tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    items: envelope.data.map((item) =>
      parseDormitoryListItem(item, envelope.meta.requestId),
    ),
    pagination: envelope.meta.pagination,
    requestId: envelope.meta.requestId,
  }
}

export async function createDormitory(
  payload: CreateDormitoryRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>('/api/v1/dormitories', {
    method: 'POST',
    body: payload,
    signal,
  })
  return {
    data: parseCreatedId(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function fetchDormitoryDetail(
  id: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<DormitoryItem>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/dormitories/${encodeURIComponent(id)}`,
    { signal },
  )
  return {
    data: parseDormitory(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function updateDormitory(
  id: string,
  payload: UpdateDormitoryRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ updated: true }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/dormitories/${encodeURIComponent(id)}`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  )
  return {
    data: parseUpdatedFlag(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function fetchDormitoryStructure(
  id: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<AcademicStructure>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/dormitories/${encodeURIComponent(id)}/structure`,
    { signal },
  )
  if (!isObject(envelope.data) || !Array.isArray(envelope.data.tracks)) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format struktur akademik asrama tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  const dorm = parseDormitory(envelope.data, envelope.meta.requestId)
  return {
    data: {
      ...dorm,
      tracks: envelope.data.tracks.map((item) =>
        parseStructureTrack(item, envelope.meta.requestId),
      ),
    },
    meta: { requestId: envelope.meta.requestId },
  }
}

function parseAvailableTrackItem(
  raw: unknown,
  requestId: string,
): AvailableTrackItem {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.name !== 'string' ||
    !raw.name ||
    !isNullableNumber(raw.targetDays) ||
    !isNullableNumber(raw.level) ||
    !Array.isArray(raw.attachedDormitoryNames) ||
    !raw.attachedDormitoryNames.every((item) => typeof item === 'string')
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar fan tersedia tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    name: raw.name,
    targetDays: raw.targetDays,
    level: raw.level,
    attachedDormitoryNames: raw.attachedDormitoryNames,
  }
}

export async function fetchAvailableDormitoryTracks(
  id: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<AvailableTrackItem[]>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/dormitories/${encodeURIComponent(id)}/available-tracks`,
    { signal },
  )
  if (!Array.isArray(envelope.data)) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar fan tersedia tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    data: envelope.data.map((item) =>
      parseAvailableTrackItem(item, envelope.meta.requestId),
    ),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function createAcademicTrack(
  dormitoryId: string,
  payload: CreateTrackRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/dormitories/${encodeURIComponent(dormitoryId)}/tracks`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
  return {
    data: parseCreatedId(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function updateAcademicTrack(
  trackId: string,
  payload: UpdateTrackRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ updated: true }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/tracks/${encodeURIComponent(trackId)}`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  )
  return {
    data: parseUpdatedFlag(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function attachTrackToDormitory(
  dormitoryId: string,
  trackId: string,
  payload: AttachTrackRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ updated: true }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/dormitories/${encodeURIComponent(dormitoryId)}/tracks/${encodeURIComponent(trackId)}`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
  return {
    data: parseUpdatedFlag(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function reorderTrackInDormitory(
  dormitoryId: string,
  trackId: string,
  payload: ReorderTrackRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ updated: true }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/dormitories/${encodeURIComponent(dormitoryId)}/tracks/${encodeURIComponent(trackId)}`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  )
  return {
    data: parseUpdatedFlag(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function detachTrackFromDormitory(
  dormitoryId: string,
  trackId: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ updated: true }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/dormitories/${encodeURIComponent(dormitoryId)}/tracks/${encodeURIComponent(trackId)}`,
    {
      method: 'DELETE',
      signal,
    },
  )
  return {
    data: parseUpdatedFlag(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function createAcademicClass(
  dormitoryId: string,
  payload: CreateClassRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/dormitories/${encodeURIComponent(dormitoryId)}/classes`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
  return {
    data: parseCreatedId(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function updateAcademicClass(
  classId: string,
  payload: UpdateClassRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ updated: true }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/classes/${encodeURIComponent(classId)}`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  )
  return {
    data: parseUpdatedFlag(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function createAcademicSubject(
  trackId: string,
  payload: CreateSubjectRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/tracks/${encodeURIComponent(trackId)}/subjects`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
  return {
    data: parseCreatedId(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function updateAcademicSubject(
  subjectId: string,
  payload: UpdateSubjectRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ updated: true }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/subjects/${encodeURIComponent(subjectId)}`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  )
  return {
    data: parseUpdatedFlag(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function createAcademicSks(
  trackId: string,
  payload: CreateSksRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/tracks/${encodeURIComponent(trackId)}/sks`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
  return {
    data: parseCreatedId(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function createAcademicSksVersion(
  sksId: string,
  payload: CreateSksVersionRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/sks/${encodeURIComponent(sksId)}/versions`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
  return {
    data: parseCreatedId(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function archiveAcademicSks(
  sksId: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ updated: true }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/sks/${encodeURIComponent(sksId)}`,
    {
      method: 'DELETE',
      signal,
    },
  )
  return {
    data: parseUpdatedFlag(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function fetchSksReconciliation(
  query: SksReconciliationQuery = {},
  signal?: AbortSignal,
): Promise<PaginatedSksReconciliation> {
  const qs = buildListQueryString(query)
  const path = qs
    ? `/api/v1/sks/reconciliation?${qs}`
    : '/api/v1/sks/reconciliation'
  const envelope = await apiRequest<unknown>(path, { signal })
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar rekonsiliasi SKS atau pagination tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    items: envelope.data.map((item) =>
      parseSksReconciliationItem(item, envelope.meta.requestId),
    ),
    pagination: envelope.meta.pagination,
    requestId: envelope.meta.requestId,
  }
}

export async function transferStudents(
  payload: TransferStudentsRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ updated: true }>> {
  const envelope = await apiRequest<unknown>('/api/v1/enrollments/transfer', {
    method: 'POST',
    body: payload,
    signal,
  })
  return {
    data: parseUpdatedFlag(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function promoteStudents(
  payload: PromoteStudentsRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ updated: true }>> {
  const envelope = await apiRequest<unknown>('/api/v1/enrollments/promote', {
    method: 'POST',
    body: payload,
    signal,
  })
  return {
    data: parseUpdatedFlag(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function moveStudentsDormitory(
  payload: MoveStudentsDormitoryRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ updated: true }>> {
  const envelope = await apiRequest<unknown>(
    '/api/v1/enrollments/move-dormitory',
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
  return {
    data: parseUpdatedFlag(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}
