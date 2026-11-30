import {
  ApiClientError,
  apiRequest,
  setCsrfToken,
  type ApiSuccessEnvelope,
} from '@/lib/api-client'
import type { components } from '@/lib/api.generated'

export type AuthRole = components['schemas']['Role']
export type AuthUser = components['schemas']['User']
export type LoginRequest = components['schemas']['LoginRequest']
export type ChangePasswordRequest =
  components['schemas']['ChangePasswordRequest']
export type SessionData = components['schemas']['SessionResponse']['data']
export type LogoutData = components['schemas']['LogoutResponse']['data']
export type ChangePasswordData =
  components['schemas']['ChangePasswordResponse']['data']

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function parseRole(raw: unknown): AuthRole | null {
  if (raw === null) {
    return null
  }
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    raw.id.trim().length === 0 ||
    typeof raw.name !== 'string' ||
    raw.name.trim().length === 0
  ) {
    throw new Error('Invalid role payload')
  }
  return {
    id: raw.id,
    name: raw.name,
  }
}

function parseSessionData(
  raw: unknown,
  requestId: string,
): SessionData {
  if (!isObject(raw) || typeof raw.csrfToken !== 'string' || !raw.csrfToken) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format respons sesi tidak valid.',
      requestId,
    })
  }
  const user = raw.user
  if (
    !isObject(user) ||
    typeof user.id !== 'string' ||
    !user.id ||
    typeof user.username !== 'string' ||
    !user.username ||
    typeof user.name !== 'string'
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data pengguna tidak valid.',
      requestId,
    })
  }
  let role: AuthRole | null
  try {
    role = parseRole(user.role ?? null)
  } catch {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format data peran pengguna tidak valid.',
      requestId,
    })
  }

  return {
    user: {
      id: user.id,
      username: user.username,
      name: user.name,
      role,
    },
    csrfToken: raw.csrfToken,
  }
}

export async function fetchCurrentSession(
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<SessionData>> {
  const envelope = await apiRequest<unknown>('/api/v1/auth/me', { signal })
  const data = parseSessionData(envelope.data, envelope.meta.requestId)
  setCsrfToken(data.csrfToken)
  return {
    data,
    meta: envelope.meta,
  }
}

export async function loginWithCredentials(
  input: LoginRequest,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<SessionData>> {
  const envelope = await apiRequest<unknown>('/api/v1/auth/login', {
    method: 'POST',
    body: input,
    signal,
    csrfToken: null,
  })
  const data = parseSessionData(envelope.data, envelope.meta.requestId)
  setCsrfToken(data.csrfToken)
  return {
    data,
    meta: envelope.meta,
  }
}

export async function logoutCurrentSession(
  csrfToken: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<LogoutData>> {
  const envelope = await apiRequest<unknown>('/api/v1/auth/logout', {
    method: 'POST',
    csrfToken,
    signal,
  })
  if (!isObject(envelope.data) || envelope.data.loggedOut !== true) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format respons logout tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  setCsrfToken(null)
  return {
    data: { loggedOut: true },
    meta: envelope.meta,
  }
}

export async function changeCurrentPassword(
  input: ChangePasswordRequest,
  csrfToken: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<ChangePasswordData>> {
  const envelope = await apiRequest<unknown>('/api/v1/auth/change-password', {
    method: 'POST',
    body: input,
    csrfToken,
    signal,
  })
  if (
    !isObject(envelope.data) ||
    envelope.data.changed !== true ||
    envelope.data.reauthenticationRequired !== true
  ) {
    throw new ApiClientError({
      status: 200,
      code: 'INVALID_RESPONSE',
      message: 'Format respons perubahan password tidak valid.',
      requestId: envelope.meta.requestId,
    })
  }
  setCsrfToken(null)
  return {
    data: {
      changed: true,
      reauthenticationRequired: true,
    },
    meta: envelope.meta,
  }
}
