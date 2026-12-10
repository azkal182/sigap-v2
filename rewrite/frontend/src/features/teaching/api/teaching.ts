import {
  ApiClientError,
  apiRequest,
  type ApiPaginationMeta,
  type ApiSuccessEnvelope,
} from '@/lib/api-client'
import type { components, operations } from '@/lib/api.generated'

export type TeachingGroupScope =
  components['schemas']['TeacherResponse']['data']['dormitories'][number]['groupScope']
export type TeacherDormitory =
  components['schemas']['TeacherResponse']['data']['dormitories'][number]
export type TeacherItem = components['schemas']['TeacherResponse']['data']
export type TeacherListQuery = NonNullable<
  operations['listTeachers']['parameters']['query']
>
export type CreateTeacherRequest =
  operations['createTeacher']['requestBody']['content']['application/json']
export type UpdateTeacherRequest =
  operations['updateTeacher']['requestBody']['content']['application/json']
export type SetTeacherStatusRequest =
  operations['setTeacherStatus']['requestBody']['content']['application/json']
export type SetTeacherDormitoriesRequest =
  operations['setTeacherDormitories']['requestBody']['content']['application/json']

export type TeacherSubstitutePair = NonNullable<
  operations['getTeacherSubstitute']['responses']['200']['content']['application/json']['data']
>
export type AssignSubstituteRequest =
  operations['assignTeacherSubstitute']['requestBody']['content']['application/json']

export type ClassHomeroomInfo =
  operations['getClassHomeroom']['responses']['200']['content']['application/json']['data']
export type ClassHomeroomAssignment = NonNullable<
  ClassHomeroomInfo['assignment']
>
export type AssignHomeroomRequest =
  operations['assignClassHomeroom']['requestBody']['content']['application/json']

export type ScheduleSlotItem =
  components['schemas']['ScheduleSlotListResponse']['data'][number]
export type ScheduleSlotListQuery = NonNullable<
  operations['listScheduleSlots']['parameters']['query']
>
export type CreateScheduleSlotRequest =
  operations['createScheduleSlot']['requestBody']['content']['application/json']
export type UpdateScheduleSlotRequest =
  operations['updateScheduleSlot']['requestBody']['content']['application/json']

export type ScheduleTimeBasis =
  components['schemas']['ScheduleListResponse']['data'][number]['timeBasis']
export type ScheduleItem =
  components['schemas']['ScheduleListResponse']['data'][number]
export type ScheduleListQuery = NonNullable<
  operations['listSchedules']['parameters']['query']
>
export type CreateScheduleRequest =
  operations['createSchedule']['requestBody']['content']['application/json']

export type ScheduleConflict =
  components['schemas']['ScheduleConflictsResponse']['data']['conflicts'][number]

export type ScheduleReconciliationItem =
  components['schemas']['ScheduleReconciliationResponse']['data'][number]
export type ScheduleReconciliationQuery = NonNullable<
  operations['listScheduleReconciliation']['parameters']['query']
>

export interface PaginatedTeachers {
  items: TeacherItem[]
  pagination: ApiPaginationMeta
  requestId: string
}

export interface PaginatedScheduleSlots {
  items: ScheduleSlotItem[]
  pagination: ApiPaginationMeta
  requestId: string
}

export interface PaginatedSchedules {
  items: ScheduleItem[]
  pagination: ApiPaginationMeta
  requestId: string
}

export interface PaginatedScheduleReconciliation {
  items: ScheduleReconciliationItem[]
  pagination: ApiPaginationMeta
  requestId: string
}

export type ScheduleMutationOutcome =
  | { kind: 'saved'; id: string; requestId: string }
  | { kind: 'conflicts'; conflicts: ScheduleConflict[]; requestId: string }

const VALID_GROUPS = new Set<TeachingGroupScope>(['PUTRA', 'PUTRI'])
const VALID_TIME_BASES = new Set<ScheduleTimeBasis>([
  'LEGACY_UTC',
  'ASIA_JAKARTA',
])

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function parseTeacherDormitory(
  raw: unknown,
  requestId: string,
): TeacherDormitory {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.name !== 'string' ||
    !raw.name ||
    typeof raw.groupScope !== 'string' ||
    !VALID_GROUPS.has(raw.groupScope as TeachingGroupScope)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format asrama pengajar tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    name: raw.name,
    groupScope: raw.groupScope as TeachingGroupScope,
  }
}

function parseTeacher(raw: unknown, requestId: string): TeacherItem {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.name !== 'string' ||
    !raw.name ||
    typeof raw.active !== 'boolean' ||
    !Array.isArray(raw.dormitories)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data pengajar tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    name: raw.name,
    active: raw.active,
    dormitories: raw.dormitories.map((item) =>
      parseTeacherDormitory(item, requestId),
    ),
  }
}

function parseSubstitutePair(
  raw: unknown,
  requestId: string,
): TeacherSubstitutePair | null {
  if (raw === null) {
    return null
  }
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.primaryTeacherId !== 'string' ||
    !raw.primaryTeacherId ||
    typeof raw.substituteTeacherId !== 'string' ||
    !raw.substituteTeacherId ||
    typeof raw.substituteTeacherName !== 'string' ||
    !raw.substituteTeacherName ||
    typeof raw.validFrom !== 'string' ||
    !raw.validFrom
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data pengajar pengganti tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    primaryTeacherId: raw.primaryTeacherId,
    substituteTeacherId: raw.substituteTeacherId,
    substituteTeacherName: raw.substituteTeacherName,
    validFrom: raw.validFrom,
  }
}

function parseHomeroomInfo(
  raw: unknown,
  requestId: string,
): ClassHomeroomInfo {
  if (
    !isObject(raw) ||
    typeof raw.classId !== 'string' ||
    !raw.classId ||
    !isNullableString(raw.legacyTeacherName)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data wali kelas tidak valid.',
      requestId,
    })
  }

  let assignment: ClassHomeroomAssignment | null = null
  if (raw.assignment !== null) {
    if (
      !isObject(raw.assignment) ||
      typeof raw.assignment.id !== 'string' ||
      !raw.assignment.id ||
      typeof raw.assignment.teacherId !== 'string' ||
      !raw.assignment.teacherId ||
      typeof raw.assignment.teacherName !== 'string' ||
      !raw.assignment.teacherName ||
      typeof raw.assignment.validFrom !== 'string' ||
      !raw.assignment.validFrom
    ) {
      throw new ApiClientError({
        status: 200,
        code: 'INVALID_RESPONSE',
        message: 'Format penugasan wali kelas tidak valid.',
        requestId,
      })
    }
    assignment = {
      id: raw.assignment.id,
      teacherId: raw.assignment.teacherId,
      teacherName: raw.assignment.teacherName,
      validFrom: raw.assignment.validFrom,
    }
  }

  return {
    classId: raw.classId,
    legacyTeacherName: raw.legacyTeacherName,
    assignment,
  }
}

function parseScheduleSlot(raw: unknown, requestId: string): ScheduleSlotItem {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.dormitoryId !== 'string' ||
    !raw.dormitoryId ||
    typeof raw.dormitoryName !== 'string' ||
    !raw.dormitoryName ||
    typeof raw.groupScope !== 'string' ||
    !VALID_GROUPS.has(raw.groupScope as TeachingGroupScope) ||
    typeof raw.slotNumber !== 'number' ||
    !Number.isInteger(raw.slotNumber) ||
    typeof raw.startTime !== 'string' ||
    !raw.startTime ||
    typeof raw.endTime !== 'string' ||
    !raw.endTime
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data slot jadwal tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    dormitoryId: raw.dormitoryId,
    dormitoryName: raw.dormitoryName,
    groupScope: raw.groupScope as TeachingGroupScope,
    slotNumber: raw.slotNumber,
    startTime: raw.startTime,
    endTime: raw.endTime,
  }
}

function parseScheduleItem(raw: unknown, requestId: string): ScheduleItem {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.classId !== 'string' ||
    !raw.classId ||
    typeof raw.className !== 'string' ||
    !raw.className ||
    typeof raw.dormitoryId !== 'string' ||
    !raw.dormitoryId ||
    typeof raw.dormitoryName !== 'string' ||
    !raw.dormitoryName ||
    typeof raw.groupScope !== 'string' ||
    !VALID_GROUPS.has(raw.groupScope as TeachingGroupScope) ||
    typeof raw.subjectId !== 'string' ||
    !raw.subjectId ||
    typeof raw.subjectName !== 'string' ||
    !raw.subjectName ||
    typeof raw.teacherId !== 'string' ||
    !raw.teacherId ||
    typeof raw.teacherName !== 'string' ||
    !raw.teacherName ||
    typeof raw.slotId !== 'string' ||
    !raw.slotId ||
    typeof raw.slotNumber !== 'number' ||
    !Number.isInteger(raw.slotNumber) ||
    typeof raw.startTime !== 'string' ||
    !raw.startTime ||
    typeof raw.endTime !== 'string' ||
    !raw.endTime ||
    typeof raw.dayOfWeek !== 'number' ||
    !Number.isInteger(raw.dayOfWeek) ||
    typeof raw.active !== 'boolean' ||
    typeof raw.validFrom !== 'string' ||
    !raw.validFrom ||
    !isNullableString(raw.validTo) ||
    typeof raw.timeBasis !== 'string' ||
    !VALID_TIME_BASES.has(raw.timeBasis as ScheduleTimeBasis) ||
    typeof raw.invalidInterval !== 'boolean' ||
    !isNullableString(raw.endedAt) ||
    !isNullableString(raw.effectiveFrom) ||
    !isNullableString(raw.sourceScheduleId)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data jadwal pelajaran tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    classId: raw.classId,
    className: raw.className,
    dormitoryId: raw.dormitoryId,
    dormitoryName: raw.dormitoryName,
    groupScope: raw.groupScope as TeachingGroupScope,
    subjectId: raw.subjectId,
    subjectName: raw.subjectName,
    teacherId: raw.teacherId,
    teacherName: raw.teacherName,
    slotId: raw.slotId,
    slotNumber: raw.slotNumber,
    startTime: raw.startTime,
    endTime: raw.endTime,
    dayOfWeek: raw.dayOfWeek,
    active: raw.active,
    validFrom: raw.validFrom,
    validTo: raw.validTo,
    timeBasis: raw.timeBasis as ScheduleTimeBasis,
    invalidInterval: raw.invalidInterval,
    endedAt: raw.endedAt,
    effectiveFrom: raw.effectiveFrom,
    sourceScheduleId: raw.sourceScheduleId,
    todayAttendanceSubmitted:
      typeof raw.todayAttendanceSubmitted === 'boolean'
        ? raw.todayAttendanceSubmitted
        : undefined,
  }
}

function parseScheduleConflict(
  raw: unknown,
  requestId: string,
): ScheduleConflict {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.dormitoryId !== 'string' ||
    !raw.dormitoryId ||
    typeof raw.className !== 'string' ||
    !raw.className ||
    typeof raw.teacherName !== 'string' ||
    !raw.teacherName ||
    typeof raw.subjectName !== 'string' ||
    !raw.subjectName ||
    typeof raw.startTime !== 'string' ||
    !raw.startTime ||
    typeof raw.endTime !== 'string' ||
    !raw.endTime
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar bentrok jadwal tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    dormitoryId: raw.dormitoryId,
    className: raw.className,
    teacherName: raw.teacherName,
    subjectName: raw.subjectName,
    startTime: raw.startTime,
    endTime: raw.endTime,
  }
}

function parseScheduleReconciliationItem(
  raw: unknown,
  requestId: string,
): ScheduleReconciliationItem {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.active !== 'boolean' ||
    typeof raw.className !== 'string' ||
    !raw.className ||
    typeof raw.dormitoryName !== 'string' ||
    !raw.dormitoryName ||
    typeof raw.subjectName !== 'string' ||
    !raw.subjectName ||
    typeof raw.teacherName !== 'string' ||
    !raw.teacherName ||
    typeof raw.invalidInterval !== 'boolean' ||
    !Array.isArray(raw.overlappingScheduleIds) ||
    !raw.overlappingScheduleIds.every((id) => typeof id === 'string') ||
    typeof raw.timeBasis !== 'string' ||
    !VALID_TIME_BASES.has(raw.timeBasis as ScheduleTimeBasis) ||
    typeof raw.validFrom !== 'string' ||
    !raw.validFrom ||
    !isNullableString(raw.validTo)
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data rekonsiliasi jadwal tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    active: raw.active,
    className: raw.className,
    dormitoryName: raw.dormitoryName,
    subjectName: raw.subjectName,
    teacherName: raw.teacherName,
    invalidInterval: raw.invalidInterval,
    overlappingScheduleIds: raw.overlappingScheduleIds,
    timeBasis: raw.timeBasis as ScheduleTimeBasis,
    validFrom: raw.validFrom,
    validTo: raw.validTo,
  }
}

function parseIdResponse(raw: unknown, requestId: string): { id: string } {
  if (!isObject(raw) || typeof raw.id !== 'string' || !raw.id) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format respons ID dari server tidak valid.',
      requestId,
    })
  }
  return { id: raw.id }
}

function parseIdOrConflicts(
  raw: unknown,
  requestId: string,
): ScheduleMutationOutcome {
  if (isObject(raw) && Array.isArray(raw.conflicts)) {
    return {
      kind: 'conflicts',
      conflicts: raw.conflicts.map((item) =>
        parseScheduleConflict(item, requestId),
      ),
      requestId,
    }
  }
  const { id } = parseIdResponse(raw, requestId)
  return {
    kind: 'saved',
    id,
    requestId,
  }
}

export async function fetchTeachersList(
  query: TeacherListQuery = {},
  signal?: AbortSignal,
): Promise<PaginatedTeachers> {
  const params = new URLSearchParams()
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  if (query.search?.trim()) params.set('search', query.search.trim())
  if (query.dormitoryId) params.set('dormitoryId', query.dormitoryId)
  if (query.active !== undefined) params.set('active', String(query.active))
  const qs = params.toString()
  const path = qs ? `/api/v1/teachers?${qs}` : '/api/v1/teachers'

  const envelope = await apiRequest<unknown>(path, { signal })
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar pengajar atau pagination tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    items: envelope.data.map((item) =>
      parseTeacher(item, envelope.meta.requestId),
    ),
    pagination: envelope.meta.pagination,
    requestId: envelope.meta.requestId,
  }
}

export async function createTeacher(
  payload: CreateTeacherRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>('/api/v1/teachers', {
    method: 'POST',
    body: payload,
    signal,
  })
  return {
    data: parseIdResponse(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function fetchTeacherDetail(
  id: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<TeacherItem>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/teachers/${encodeURIComponent(id)}`,
    { signal },
  )
  return {
    data: parseTeacher(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function updateTeacher(
  id: string,
  payload: UpdateTeacherRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/teachers/${encodeURIComponent(id)}`,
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

export async function setTeacherStatus(
  id: string,
  payload: SetTeacherStatusRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/teachers/${encodeURIComponent(id)}/status`,
    {
      method: 'PUT',
      body: payload,
      signal,
    },
  )
  return {
    data: parseIdResponse(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function setTeacherDormitories(
  id: string,
  payload: SetTeacherDormitoriesRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/teachers/${encodeURIComponent(id)}/dormitories`,
    {
      method: 'PUT',
      body: payload,
      signal,
    },
  )
  return {
    data: parseIdResponse(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function fetchTeacherSubstitute(
  id: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<TeacherSubstitutePair | null>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/teachers/${encodeURIComponent(id)}/substitute`,
    { signal },
  )
  return {
    data: parseSubstitutePair(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function assignTeacherSubstitute(
  id: string,
  payload: AssignSubstituteRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/teachers/${encodeURIComponent(id)}/substitute`,
    {
      method: 'PUT',
      body: payload,
      signal,
    },
  )
  return {
    data: parseIdResponse(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function fetchClassHomeroom(
  classId: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<ClassHomeroomInfo>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/classes/${encodeURIComponent(classId)}/homeroom`,
    { signal },
  )
  return {
    data: parseHomeroomInfo(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function assignClassHomeroom(
  classId: string,
  payload: AssignHomeroomRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/classes/${encodeURIComponent(classId)}/homeroom`,
    {
      method: 'PUT',
      body: payload,
      signal,
    },
  )
  return {
    data: parseIdResponse(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function closeClassHomeroom(
  classId: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/classes/${encodeURIComponent(classId)}/homeroom`,
    {
      method: 'DELETE',
      signal,
    },
  )
  return {
    data: parseIdResponse(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function fetchScheduleSlotsList(
  query: ScheduleSlotListQuery = {},
  signal?: AbortSignal,
): Promise<PaginatedScheduleSlots> {
  const params = new URLSearchParams()
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  if (query.search?.trim()) params.set('search', query.search.trim())
  const qs = params.toString()
  const path = qs ? `/api/v1/schedule-slots?${qs}` : '/api/v1/schedule-slots'

  const envelope = await apiRequest<unknown>(path, { signal })
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar slot jadwal atau pagination tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    items: envelope.data.map((item) =>
      parseScheduleSlot(item, envelope.meta.requestId),
    ),
    pagination: envelope.meta.pagination,
    requestId: envelope.meta.requestId,
  }
}

export async function createScheduleSlot(
  payload: CreateScheduleSlotRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>('/api/v1/schedule-slots', {
    method: 'POST',
    body: payload,
    signal,
  })
  return {
    data: parseIdResponse(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function updateScheduleSlot(
  slotId: string,
  payload: UpdateScheduleSlotRequest,
  signal?: AbortSignal,
): Promise<ScheduleMutationOutcome> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/schedule-slots/${encodeURIComponent(slotId)}`,
    {
      method: 'PUT',
      body: payload,
      signal,
    },
  )
  return parseIdOrConflicts(envelope.data, envelope.meta.requestId)
}

export async function closeScheduleSlot(
  slotId: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/schedule-slots/${encodeURIComponent(slotId)}`,
    {
      method: 'DELETE',
      signal,
    },
  )
  return {
    data: parseIdResponse(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function fetchSchedulesList(
  query: ScheduleListQuery = {},
  signal?: AbortSignal,
): Promise<PaginatedSchedules> {
  const params = new URLSearchParams()
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  if (query.search?.trim()) params.set('search', query.search.trim())
  if (query.dormitoryId) params.set('dormitoryId', query.dormitoryId)
  if (query.teacherId) params.set('teacherId', query.teacherId)
  if (query.classId) params.set('classId', query.classId)
  if (query.active !== undefined) params.set('active', String(query.active))
  if (query.dayOfWeek !== undefined) {
    params.set('dayOfWeek', String(query.dayOfWeek))
  }
  const qs = params.toString()
  const path = qs ? `/api/v1/schedules?${qs}` : '/api/v1/schedules'

  const envelope = await apiRequest<unknown>(path, { signal })
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar jadwal atau pagination tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    items: envelope.data.map((item) =>
      parseScheduleItem(item, envelope.meta.requestId),
    ),
    pagination: envelope.meta.pagination,
    requestId: envelope.meta.requestId,
  }
}

export async function createSchedule(
  payload: CreateScheduleRequest,
  signal?: AbortSignal,
): Promise<ScheduleMutationOutcome> {
  const envelope = await apiRequest<unknown>('/api/v1/schedules', {
    method: 'POST',
    body: payload,
    signal,
  })
  return parseIdOrConflicts(envelope.data, envelope.meta.requestId)
}

export async function closeSchedule(
  scheduleId: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const envelope = await apiRequest<unknown>(
    `/api/v1/schedules/${encodeURIComponent(scheduleId)}`,
    {
      method: 'DELETE',
      signal,
    },
  )
  return {
    data: parseIdResponse(envelope.data, envelope.meta.requestId),
    meta: { requestId: envelope.meta.requestId },
  }
}

export async function fetchScheduleReconciliation(
  query: ScheduleReconciliationQuery = {},
  signal?: AbortSignal,
): Promise<PaginatedScheduleReconciliation> {
  const params = new URLSearchParams()
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  if (query.search?.trim()) params.set('search', query.search.trim())
  const qs = params.toString()
  const path = qs
    ? `/api/v1/schedules/reconciliation?${qs}`
    : '/api/v1/schedules/reconciliation'

  const envelope = await apiRequest<unknown>(path, { signal })
  if (!Array.isArray(envelope.data) || !envelope.meta.pagination) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar rekonsiliasi jadwal atau pagination tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  return {
    items: envelope.data.map((item) =>
      parseScheduleReconciliationItem(item, envelope.meta.requestId),
    ),
    pagination: envelope.meta.pagination,
    requestId: envelope.meta.requestId,
  }
}
