export const DEFAULT_API_TIMEOUT_MS = 5000

export interface ApiErrorDetail {
  field?: string
  code: string
  message: string
}

export interface ApiErrorPayload {
  code: string
  message: string
  details: ApiErrorDetail[]
}

export interface ApiMeta {
  requestId: string
}

export interface ApiSuccessEnvelope<T> {
  data: T
  meta: ApiMeta
}

export interface ApiErrorEnvelope {
  error: ApiErrorPayload
  meta: ApiMeta
}

export class ApiClientError extends Error {
  readonly status: number
  readonly code: string
  readonly details: ApiErrorDetail[]
  readonly requestId: string | null

  constructor(options: {
    status: number
    code: string
    message: string
    details?: ApiErrorDetail[]
    requestId?: string | null
  }) {
    super(options.message)
    this.name = 'ApiClientError'
    this.status = options.status
    this.code = options.code
    this.details = options.details ?? []
    this.requestId = options.requestId ?? null
  }
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE'
  headers?: Record<string, string>
  body?: unknown
  signal?: AbortSignal
  timeoutMs?: number
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function extractHeaderRequestId(headers: Headers): string | null {
  const value = headers.get('x-request-id')?.trim()
  return value && value.length > 0 ? value : null
}

function parseMetaRequestId(payload: unknown): string | null {
  if (!isObject(payload) || !isObject(payload.meta)) {
    return null
  }
  const requestId = payload.meta.requestId
  return typeof requestId === 'string' && requestId.trim().length > 0
    ? requestId.trim()
    : null
}

function parseErrorPayload(payload: unknown): ApiErrorPayload | null {
  if (!isObject(payload) || !isObject(payload.error)) {
    return null
  }
  const { code, message, details } = payload.error
  if (typeof code !== 'string' || typeof message !== 'string') {
    return null
  }
  const safeDetails: ApiErrorDetail[] = Array.isArray(details)
    ? details
        .filter(isObject)
        .filter(
          (item) =>
            typeof item.code === 'string' && typeof item.message === 'string',
        )
        .map((item) => ({
          ...(typeof item.field === 'string' ? { field: item.field } : {}),
          code: String(item.code),
          message: String(item.message),
        }))
    : []
  return {
    code,
    message,
    details: safeDetails,
  }
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<ApiSuccessEnvelope<T>> {
  const headers = new Headers(options.headers)
  if (!headers.has('accept')) {
    headers.set('accept', 'application/json')
  }
  let body: BodyInit | undefined
  if (options.body !== undefined) {
    if (!headers.has('content-type')) {
      headers.set('content-type', 'application/json')
    }
    body = JSON.stringify(options.body)
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_API_TIMEOUT_MS
  const requestController = new AbortController()
  let timedOut = false
  let timeoutId: ReturnType<typeof setTimeout> | undefined

  const handleCallerAbort = () => {
    requestController.abort(options.signal?.reason)
  }

  if (options.signal) {
    if (options.signal.aborted) {
      requestController.abort(options.signal.reason)
    } else {
      options.signal.addEventListener('abort', handleCallerAbort, {
        once: true,
      })
    }
  }

  if (timeoutMs > 0) {
    timeoutId = setTimeout(() => {
      timedOut = true
      requestController.abort(
        new DOMException('The operation was aborted due to timeout', 'TimeoutError'),
      )
    }, timeoutMs)
  }

  let response: Response
  try {
    response = await fetch(path, {
      method: options.method ?? 'GET',
      headers,
      body,
      signal: requestController.signal,
      cache: 'no-store',
    })
  } catch (cause) {
    if (timedOut) {
      throw new ApiClientError({
        status: 504,
        code: 'DEPENDENCY_TIMEOUT',
        message: 'Permintaan ke layanan melewati batas waktu.',
        requestId: null,
      })
    }
    if (
      options.signal?.aborted ||
      (cause instanceof DOMException && cause.name === 'AbortError')
    ) {
      throw cause
    }
    throw new ApiClientError({
      status: 0,
      code: 'NETWORK_ERROR',
      message: 'Tidak dapat terhubung ke layanan.',
      requestId: null,
    })
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId)
    }
    options.signal?.removeEventListener('abort', handleCallerAbort)
  }

  const headerRequestId = extractHeaderRequestId(response.headers)

  if (response.status === 204) {
    return {
      data: null as T,
      meta: { requestId: headerRequestId ?? '' },
    }
  }

  let payload: unknown = null
  const contentType = response.headers.get('content-type') ?? ''
  if (contentType.includes('application/json')) {
    try {
      payload = await response.json()
    } catch {
      payload = null
    }
  }

  const requestId = parseMetaRequestId(payload) ?? headerRequestId

  if (!response.ok) {
    const parsedError = parseErrorPayload(payload)
    throw new ApiClientError({
      status: response.status,
      code: parsedError?.code ?? 'SERVICE_UNAVAILABLE',
      message: parsedError?.message ?? 'Layanan belum tersedia.',
      details: parsedError?.details ?? [],
      requestId,
    })
  }

  if (!isObject(payload) || !('data' in payload) || !requestId) {
    throw new ApiClientError({
      status: response.status,
      code: 'INVALID_RESPONSE',
      message: 'Format respons layanan tidak valid.',
      requestId,
    })
  }

  return {
    data: payload.data as T,
    meta: { requestId },
  }
}
