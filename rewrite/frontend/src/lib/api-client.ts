export const DEFAULT_API_TIMEOUT_MS = 5000

let inMemoryCsrfToken: string | null = null

export function setCsrfToken(token: string | null): void {
  const trimmed = token?.trim() ?? ''
  inMemoryCsrfToken = trimmed.length > 0 ? trimmed : null
}

export function getCsrfToken(): string | null {
  return inMemoryCsrfToken
}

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

export interface ApiPaginationMeta {
  page: number
  limit: number
  total: number
  totalPages: number
}

export interface ApiMeta {
  requestId: string
  pagination?: ApiPaginationMeta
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
  csrfToken?: string | null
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

function parseMetaPagination(payload: unknown): ApiPaginationMeta | undefined {
  if (!isObject(payload) || !isObject(payload.meta) || !isObject(payload.meta.pagination)) {
    return undefined
  }
  const { page, limit, total, totalPages } = payload.meta.pagination
  if (
    typeof page !== 'number' ||
    !Number.isInteger(page) ||
    page < 1 ||
    typeof limit !== 'number' ||
    !Number.isInteger(limit) ||
    limit < 1 ||
    typeof total !== 'number' ||
    !Number.isInteger(total) ||
    total < 0 ||
    typeof totalPages !== 'number' ||
    !Number.isInteger(totalPages) ||
    totalPages < 0
  ) {
    return undefined
  }
  return { page, limit, total, totalPages }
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
  const method = options.method ?? 'GET'
  const headers = new Headers(options.headers)
  if (!headers.has('accept')) {
    headers.set('accept', 'application/json')
  }

  const effectiveCsrf =
    options.csrfToken !== undefined ? options.csrfToken : inMemoryCsrfToken
  if (
    effectiveCsrf &&
    method !== 'GET' &&
    !headers.has('x-csrf-token')
  ) {
    headers.set('x-csrf-token', effectiveCsrf)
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
  let rejectAbortSignal: ((reason?: unknown) => void) | undefined

  const abortPromise = new Promise<never>((_resolve, reject) => {
    rejectAbortSignal = reject
  })

  const triggerAbort = (reason: unknown) => {
    requestController.abort(reason)
    rejectAbortSignal?.(
      reason ?? new DOMException('The operation was aborted.', 'AbortError'),
    )
  }

  const handleCallerAbort = () => {
    triggerAbort(
      options.signal?.reason ??
        new DOMException('The operation was aborted.', 'AbortError'),
    )
  }

  if (options.signal) {
    if (options.signal.aborted) {
      handleCallerAbort()
    } else {
      options.signal.addEventListener('abort', handleCallerAbort, {
        once: true,
      })
    }
  }

  if (timeoutMs > 0) {
    timeoutId = setTimeout(() => {
      timedOut = true
      triggerAbort(
        new DOMException(
          'The operation was aborted due to timeout',
          'TimeoutError',
        ),
      )
    }, timeoutMs)
  }

  let response: Response
  let headerRequestId: string | null = null
  let payload: unknown = null

  try {
    response = await Promise.race([
      fetch(path, {
        method,
        headers,
        body,
        credentials: 'same-origin',
        signal: requestController.signal,
        cache: 'no-store',
      }),
      abortPromise,
    ])

    headerRequestId = extractHeaderRequestId(response.headers)

    if (response.status === 204) {
      return {
        data: null as T,
        meta: { requestId: headerRequestId ?? '' },
      }
    }

    const contentType = response.headers.get('content-type') ?? ''
    if (contentType.includes('application/json')) {
      try {
        payload = await Promise.race([response.json(), abortPromise])
      } catch (bodyCause) {
        if (
          timedOut ||
          options.signal?.aborted ||
          requestController.signal.aborted
        ) {
          throw bodyCause
        }
        payload = null
      }
    }
  } catch (cause) {
    if (timedOut) {
      throw new ApiClientError({
        status: 504,
        code: 'DEPENDENCY_TIMEOUT',
        message: 'Permintaan ke layanan melewati batas waktu.',
        requestId: headerRequestId,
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
      requestId: headerRequestId,
    })
  } finally {
    if (timeoutId !== undefined) {
      clearTimeout(timeoutId)
    }
    options.signal?.removeEventListener('abort', handleCallerAbort)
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

  const pagination = parseMetaPagination(payload)

  return {
    data: payload.data as T,
    meta: pagination ? { requestId, pagination } : { requestId },
  }
}
