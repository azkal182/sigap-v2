import {
  ApiClientError,
  type ApiPaginationMeta,
  type ApiSuccessEnvelope,
  apiRequest,
} from '@/lib/api-client'
import type { components, operations } from '@/lib/api.generated'

export type GroupScope = 'PUTRA' | 'PUTRI'
export type AdminCatalogKind =
  operations['getAdminCatalog']['parameters']['path']['kind']
export type UserListQuery = NonNullable<
  operations['listUsers']['parameters']['query']
>

export type MyAccessData = components['schemas']['MyAccessResponse']['data']
export type AccessPermission = MyAccessData['permissions'][number]
export type AccessDormitory = MyAccessData['dormitories'][number]
export type AdminRoleSummary = components['schemas']['Role']
export type AdminUserSummary = components['schemas']['AdminUser']
export type AdminUserDetail =
  components['schemas']['AdminUserDetailResponse']['data']
export type ScopeReviewItem = NonNullable<
  AdminUserDetail['scopeReview']
>[number]
export type AdminUserTeacherAssignment = NonNullable<
  AdminUserDetail['teacherAssignment']
>
export type PermissionOverride =
  AdminUserDetail['permissionOverrides'][number]
export type RoleDetail = components['schemas']['RoleDetailResponse']['data']

export type CreateUserRequest = components['schemas']['CreateUserRequest']
export type UpdateUserRequest = components['schemas']['UpdateUserRequest']
export type SetUserAccessRequest = components['schemas']['SetUserAccessRequest']
export type ResetUserPasswordRequest =
  components['schemas']['ResetUserPasswordRequest']
export type SaveRoleRequest = components['schemas']['SaveRoleRequest']

export interface AdminUserListResult {
  items: AdminUserSummary[]
  pagination: ApiPaginationMeta
  requestId: string
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function isGroupScope(value: unknown): value is GroupScope {
  return value === 'PUTRA' || value === 'PUTRI'
}

function invalidResponse(requestId: string | null): ApiClientError {
  return new ApiClientError({
    status: 500,
    code: 'INVALID_RESPONSE',
    message: 'Format respons administrasi akses tidak valid.',
    requestId,
  })
}

function parseRoleSummary(value: unknown): AdminRoleSummary | null {
  if (
    !isObject(value) ||
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.name)
  ) {
    return null
  }
  return {
    id: value.id,
    name: value.name,
  }
}

function parsePermissionItem(value: unknown): AccessPermission | null {
  if (
    !isObject(value) ||
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.resource) ||
    !isNonEmptyString(value.action)
  ) {
    return null
  }
  return {
    id: value.id,
    resource: value.resource,
    action: value.action,
  }
}

function parseDormitoryItem(value: unknown): AccessDormitory | null {
  if (
    !isObject(value) ||
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.name) ||
    !isGroupScope(value.groupScope)
  ) {
    return null
  }
  return {
    id: value.id,
    name: value.name,
    groupScope: value.groupScope,
  }
}

function parseStringArray(value: unknown): string[] | null {
  if (!Array.isArray(value)) {
    return null
  }
  const result: string[] = []
  for (const item of value) {
    if (!isNonEmptyString(item)) {
      return null
    }
    result.push(item)
  }
  return result
}

function parseGroupScopes(value: unknown): GroupScope[] | null {
  if (!Array.isArray(value)) {
    return null
  }
  const result: GroupScope[] = []
  for (const item of value) {
    if (!isGroupScope(item)) {
      return null
    }
    result.push(item)
  }
  return result
}

function parseOverrides(value: unknown): PermissionOverride[] | null {
  if (!Array.isArray(value)) {
    return null
  }
  const result: PermissionOverride[] = []
  for (const item of value) {
    if (
      !isObject(item) ||
      !isNonEmptyString(item.permissionId) ||
      typeof item.allow !== 'boolean'
    ) {
      return null
    }
    result.push({
      permissionId: item.permissionId,
      allow: item.allow,
    })
  }
  return result
}

function parseAdminUserSummary(value: unknown): AdminUserSummary | null {
  if (
    !isObject(value) ||
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.username) ||
    !isNonEmptyString(value.name) ||
    typeof value.enabled !== 'boolean'
  ) {
    return null
  }
  let role: AdminRoleSummary | null = null
  if (value.role !== null && value.role !== undefined) {
    const parsedRole = parseRoleSummary(value.role)
    if (!parsedRole) {
      return null
    }
    role = parsedRole
  }
  return {
    id: value.id,
    username: value.username,
    name: value.name,
    enabled: value.enabled,
    role,
  }
}

function parseScopeReview(value: unknown): ScopeReviewItem[] | null {
  if (value === undefined) {
    return []
  }
  if (!Array.isArray(value)) {
    return null
  }
  const result: ScopeReviewItem[] = []
  for (const item of value) {
    if (
      !isObject(item) ||
      !isNonEmptyString(item.dormitoryId) ||
      item.reason !== 'GROUP_NOT_ASSIGNED'
    ) {
      return null
    }
    result.push({
      dormitoryId: item.dormitoryId,
      reason: 'GROUP_NOT_ASSIGNED',
    })
  }
  return result
}

function parseOptionalBoolean(value: unknown): boolean | null {
  if (value === undefined) {
    return false
  }
  return typeof value === 'boolean' ? value : null
}

function parseTeacherAssignment(
  value: unknown,
): AdminUserTeacherAssignment | null | undefined {
  if (value === undefined || value === null) {
    return null
  }
  if (
    !isObject(value) ||
    !isNonEmptyString(value.teacherId) ||
    !isNonEmptyString(value.name) ||
    typeof value.active !== 'boolean' ||
    !Array.isArray(value.dormitories) ||
    typeof value.outOfScopeDormitoryCount !== 'number' ||
    !Number.isInteger(value.outOfScopeDormitoryCount) ||
    value.outOfScopeDormitoryCount < 0
  ) {
    return undefined
  }
  const dormitories: AdminUserTeacherAssignment['dormitories'] = []
  for (const dorm of value.dormitories) {
    if (
      !isObject(dorm) ||
      !isNonEmptyString(dorm.id) ||
      !isNonEmptyString(dorm.name) ||
      (dorm.groupScope !== 'PUTRA' && dorm.groupScope !== 'PUTRI')
    ) {
      return undefined
    }
    dormitories.push({
      id: dorm.id,
      name: dorm.name,
      groupScope: dorm.groupScope,
    })
  }
  return {
    teacherId: value.teacherId,
    name: value.name,
    active: value.active,
    dormitories,
    outOfScopeDormitoryCount: value.outOfScopeDormitoryCount,
  }
}

function parseAdminUserDetail(value: unknown): AdminUserDetail | null {
  const base = parseAdminUserSummary(value)
  if (!base || !isObject(value)) {
    return null
  }
  const allDormitories = parseOptionalBoolean(value.allDormitories)
  const teacherAssignment = parseTeacherAssignment(value.teacherAssignment)
  const scopeReview = parseScopeReview(value.scopeReview)
  const groupScopes = parseGroupScopes(value.groupScopes)
  const dormitoryIds = parseStringArray(value.dormitoryIds)
  const permissionIds = parseStringArray(value.permissionIds)
  const directDormitoryIds = parseStringArray(value.directDormitoryIds)
  const permissionOverrides = parseOverrides(value.permissionOverrides)

  if (
    allDormitories === null ||
    teacherAssignment === undefined ||
    !scopeReview ||
    !groupScopes ||
    !dormitoryIds ||
    !permissionIds ||
    !directDormitoryIds ||
    !permissionOverrides
  ) {
    return null
  }

  return {
    ...base,
    allDormitories,
    teacherAssignment,
    scopeReview,
    groupScopes,
    dormitoryIds,
    permissionIds,
    directDormitoryIds,
    permissionOverrides,
  }
}

function parseRoleDetail(value: unknown): RoleDetail | null {
  if (
    !isObject(value) ||
    !isNonEmptyString(value.id) ||
    !isNonEmptyString(value.name) ||
    typeof value.editable !== 'boolean'
  ) {
    return null
  }
  const permissionIds = parseStringArray(value.permissionIds)
  const dormitoryIds =
    value.dormitoryIds === undefined ? [] : parseStringArray(value.dormitoryIds)
  if (!permissionIds || !dormitoryIds) {
    return null
  }
  return {
    id: value.id,
    name: value.name,
    editable: value.editable,
    permissionIds,
    dormitoryIds,
  }
}

export function buildUsersQueryPath(query: UserListQuery): string {
  const params = new URLSearchParams()
  if (query.page !== undefined) {
    params.set('page', String(query.page))
  }
  if (query.limit !== undefined) {
    params.set('limit', String(query.limit))
  }
  if (query.search && query.search.trim().length > 0) {
    params.set('search', query.search.trim())
  }
  const serialized = params.toString()
  return serialized ? `/api/v1/users?${serialized}` : '/api/v1/users'
}

export async function fetchMyAccess(
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<MyAccessData>> {
  const response = await apiRequest<unknown>('/api/v1/access/me', {
    method: 'GET',
    signal,
  })
  const raw = response.data
  if (!isObject(raw) || !Array.isArray(raw.permissions) || !Array.isArray(raw.dormitories)) {
    throw invalidResponse(response.meta.requestId || null)
  }
  const allDormitories = parseOptionalBoolean(raw.allDormitories)
  const groupScopes = parseGroupScopes(raw.groupScopes)
  if (allDormitories === null || !groupScopes) {
    throw invalidResponse(response.meta.requestId || null)
  }
  const permissions: AccessPermission[] = []
  for (const item of raw.permissions) {
    const parsed = parsePermissionItem(item)
    if (!parsed) {
      throw invalidResponse(response.meta.requestId || null)
    }
    permissions.push(parsed)
  }
  const dormitories: AccessDormitory[] = []
  for (const item of raw.dormitories) {
    const parsed = parseDormitoryItem(item)
    if (!parsed) {
      throw invalidResponse(response.meta.requestId || null)
    }
    dormitories.push(parsed)
  }
  return {
    data: { allDormitories, permissions, groupScopes, dormitories },
    meta: response.meta,
  }
}

export async function fetchRolesCatalog(
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<AdminRoleSummary[]>> {
  const response = await apiRequest<unknown>('/api/v1/admin/catalog/roles', {
    method: 'GET',
    signal,
  })
  if (!Array.isArray(response.data)) {
    throw invalidResponse(response.meta.requestId || null)
  }
  const roles: AdminRoleSummary[] = []
  for (const item of response.data) {
    const parsed = parseRoleSummary(item)
    if (!parsed) {
      throw invalidResponse(response.meta.requestId || null)
    }
    roles.push(parsed)
  }
  return { data: roles, meta: response.meta }
}

export async function fetchPermissionsCatalog(
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<AccessPermission[]>> {
  const response = await apiRequest<unknown>(
    '/api/v1/admin/catalog/permissions',
    {
      method: 'GET',
      signal,
    },
  )
  if (!Array.isArray(response.data)) {
    throw invalidResponse(response.meta.requestId || null)
  }
  const permissions: AccessPermission[] = []
  for (const item of response.data) {
    const parsed = parsePermissionItem(item)
    if (!parsed) {
      throw invalidResponse(response.meta.requestId || null)
    }
    permissions.push(parsed)
  }
  return { data: permissions, meta: response.meta }
}

export async function fetchDormitoriesCatalog(
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<AccessDormitory[]>> {
  const response = await apiRequest<unknown>(
    '/api/v1/admin/catalog/dormitories',
    {
      method: 'GET',
      signal,
    },
  )
  if (!Array.isArray(response.data)) {
    throw invalidResponse(response.meta.requestId || null)
  }
  const dormitories: AccessDormitory[] = []
  for (const item of response.data) {
    const parsed = parseDormitoryItem(item)
    if (!parsed) {
      throw invalidResponse(response.meta.requestId || null)
    }
    dormitories.push(parsed)
  }
  return { data: dormitories, meta: response.meta }
}

export async function fetchUsersList(
  query: UserListQuery,
  signal?: AbortSignal,
): Promise<AdminUserListResult> {
  const path = buildUsersQueryPath(query)
  const response = await apiRequest<unknown>(path, {
    method: 'GET',
    signal,
  })
  if (!Array.isArray(response.data) || !response.meta.pagination) {
    throw invalidResponse(response.meta.requestId || null)
  }
  const items: AdminUserSummary[] = []
  for (const item of response.data) {
    const parsed = parseAdminUserSummary(item)
    if (!parsed) {
      throw invalidResponse(response.meta.requestId || null)
    }
    items.push(parsed)
  }
  return {
    items,
    pagination: response.meta.pagination,
    requestId: response.meta.requestId,
  }
}

export async function fetchUserDetail(
  userId: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<AdminUserDetail>> {
  const response = await apiRequest<unknown>(
    `/api/v1/users/${encodeURIComponent(userId)}`,
    {
      method: 'GET',
      signal,
    },
  )
  const parsed = parseAdminUserDetail(response.data)
  if (!parsed) {
    throw invalidResponse(response.meta.requestId || null)
  }
  return { data: parsed, meta: response.meta }
}

export async function createAdminUser(
  payload: CreateUserRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const response = await apiRequest<unknown>('/api/v1/users', {
    method: 'POST',
    body: payload,
    signal,
  })
  if (!isObject(response.data) || !isNonEmptyString(response.data.id)) {
    throw invalidResponse(response.meta.requestId || null)
  }
  return { data: { id: response.data.id }, meta: response.meta }
}

export async function updateAdminUser(
  userId: string,
  payload: UpdateUserRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ updated: true }>> {
  const response = await apiRequest<unknown>(
    `/api/v1/users/${encodeURIComponent(userId)}`,
    {
      method: 'PATCH',
      body: payload,
      signal,
    },
  )
  if (!isObject(response.data) || response.data.updated !== true) {
    throw invalidResponse(response.meta.requestId || null)
  }
  return { data: { updated: true }, meta: response.meta }
}

export async function setAdminUserAccess(
  userId: string,
  payload: SetUserAccessRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ updated: true }>> {
  const response = await apiRequest<unknown>(
    `/api/v1/users/${encodeURIComponent(userId)}/access`,
    {
      method: 'PUT',
      body: payload,
      signal,
    },
  )
  if (!isObject(response.data) || response.data.updated !== true) {
    throw invalidResponse(response.meta.requestId || null)
  }
  return { data: { updated: true }, meta: response.meta }
}

export async function resetAdminUserPassword(
  userId: string,
  payload: ResetUserPasswordRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ changed: true }>> {
  const response = await apiRequest<unknown>(
    `/api/v1/users/${encodeURIComponent(userId)}/reset-password`,
    {
      method: 'POST',
      body: payload,
      signal,
    },
  )
  if (!isObject(response.data) || response.data.changed !== true) {
    throw invalidResponse(response.meta.requestId || null)
  }
  return { data: { changed: true }, meta: response.meta }
}

export async function fetchRoleDetail(
  roleId: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<RoleDetail>> {
  const response = await apiRequest<unknown>(
    `/api/v1/roles/${encodeURIComponent(roleId)}`,
    {
      method: 'GET',
      signal,
    },
  )
  const parsed = parseRoleDetail(response.data)
  if (!parsed) {
    throw invalidResponse(response.meta.requestId || null)
  }
  return { data: parsed, meta: response.meta }
}

export async function createAdminRole(
  payload: SaveRoleRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const response = await apiRequest<unknown>('/api/v1/roles', {
    method: 'POST',
    body: payload,
    signal,
  })
  if (!isObject(response.data) || !isNonEmptyString(response.data.id)) {
    throw invalidResponse(response.meta.requestId || null)
  }
  return { data: { id: response.data.id }, meta: response.meta }
}

export async function updateAdminRole(
  roleId: string,
  payload: SaveRoleRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ id: string }>> {
  const response = await apiRequest<unknown>(
    `/api/v1/roles/${encodeURIComponent(roleId)}`,
    {
      method: 'PUT',
      body: payload,
      signal,
    },
  )
  if (!isObject(response.data) || !isNonEmptyString(response.data.id)) {
    throw invalidResponse(response.meta.requestId || null)
  }
  return { data: { id: response.data.id }, meta: response.meta }
}

export async function deleteAdminRole(
  roleId: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<{ deleted: true }>> {
  const response = await apiRequest<unknown>(
    `/api/v1/roles/${encodeURIComponent(roleId)}`,
    {
      method: 'DELETE',
      signal,
    },
  )
  if (!isObject(response.data) || response.data.deleted !== true) {
    throw invalidResponse(response.meta.requestId || null)
  }
  return { data: { deleted: true }, meta: response.meta }
}
