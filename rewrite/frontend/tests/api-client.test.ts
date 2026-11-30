import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ApiClientError,
  apiRequest,
  getCsrfToken,
  setCsrfToken,
} from '@/lib/api-client'

describe('apiRequest', () => {
  afterEach(() => {
    setCsrfToken(null)
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('parses standard 200 JSON success envelope and meta.requestId', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          data: { status: 'ready' },
          meta: { requestId: '00000000-0000-4000-8000-000000000001' },
        }),
        {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'x-request-id': '00000000-0000-4000-8000-000000000001',
          },
        },
      ),
    )

    const result = await apiRequest<{ status: string }>('/health/ready')
    expect(result.data).toEqual({ status: 'ready' })
    expect(result.meta.requestId).toBe('00000000-0000-4000-8000-000000000001')
  })

  it('handles 204 No Content with X-Request-Id header', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, {
        status: 204,
        headers: {
          'x-request-id': '00000000-0000-4000-8000-000000000002',
        },
      }),
    )

    const result = await apiRequest<null>('/noop', { method: 'DELETE' })
    expect(result.data).toBeNull()
    expect(result.meta.requestId).toBe('00000000-0000-4000-8000-000000000002')
  })

  it('throws ApiClientError with parsed error code, details and requestId on failure response', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'SERVICE_UNAVAILABLE',
            message: 'Layanan belum siap.',
            details: [
              {
                field: 'database',
                code: 'UNAVAILABLE',
                message: 'Koneksi belum siap.',
              },
            ],
          },
          meta: { requestId: '00000000-0000-4000-8000-000000000003' },
        }),
        {
          status: 503,
          headers: {
            'content-type': 'application/json',
            'x-request-id': '00000000-0000-4000-8000-000000000003',
          },
        },
      ),
    )

    await expect(apiRequest('/health/ready')).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 503,
      code: 'SERVICE_UNAVAILABLE',
      message: 'Layanan belum siap.',
      requestId: '00000000-0000-4000-8000-000000000003',
      details: [
        {
          field: 'database',
          code: 'UNAVAILABLE',
          message: 'Koneksi belum siap.',
        },
      ],
    })
  })

  it('rejects malformed 200 response that lacks envelope data or requestId', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({ unexpected: true }), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      }),
    )

    await expect(apiRequest('/health/ready')).rejects.toBeInstanceOf(
      ApiClientError,
    )
    await expect(apiRequest('/health/ready')).rejects.toMatchObject({
      code: 'INVALID_RESPONSE',
    })
  })

  it('aborts request and throws DEPENDENCY_TIMEOUT when timeoutMs is exceeded before headers', async () => {
    let capturedSignal: AbortSignal | undefined
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedSignal = init?.signal ?? undefined
        return new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener(
            'abort',
            () => {
              reject(
                new DOMException('The operation was aborted.', 'AbortError'),
              )
            },
            { once: true },
          )
        })
      },
    )

    await expect(
      apiRequest('/health/ready', { timeoutMs: 25 }),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 504,
      code: 'DEPENDENCY_TIMEOUT',
    })
    expect(capturedSignal?.aborted).toBe(true)
  })

  it('enforces timeout and caller cancellation even while response JSON body is stalled after headers', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({
        'content-type': 'application/json',
        'x-request-id': '00000000-0000-4000-8000-000000000099',
      }),
      json: () =>
        new Promise(() => {
          // stalled body stream
        }),
    } as unknown as Response))

    await expect(
      apiRequest('/health/ready', { timeoutMs: 30 }),
    ).rejects.toMatchObject({
      name: 'ApiClientError',
      status: 504,
      code: 'DEPENDENCY_TIMEOUT',
      requestId: '00000000-0000-4000-8000-000000000099',
    })

    const callerController = new AbortController()
    setTimeout(() => callerController.abort(), 20)
    await expect(
      apiRequest('/health/ready', {
        signal: callerController.signal,
        timeoutMs: 2000,
      }),
    ).rejects.toMatchObject({
      name: 'AbortError',
    })
  })

  it('attaches in-memory X-CSRF-Token header on state-changing requests and omits it on GET', async () => {
    setCsrfToken('synthetic-csrf-token')
    expect(getCsrfToken()).toBe('synthetic-csrf-token')

    const seenHeaders: Array<Headers> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (_input: RequestInfo | URL, init?: RequestInit) => {
        seenHeaders.push(new Headers(init?.headers))
        return new Response(
          JSON.stringify({
            data: { loggedOut: true },
            meta: { requestId: '00000000-0000-4000-8000-000000000077' },
          }),
          {
            status: 200,
            headers: {
              'content-type': 'application/json',
              'x-request-id': '00000000-0000-4000-8000-000000000077',
            },
          },
        )
      },
    )

    await apiRequest('/api/v1/auth/me', { method: 'GET' })
    await apiRequest('/api/v1/auth/logout', { method: 'POST' })

    expect(seenHeaders[0]?.get('x-csrf-token')).toBeNull()
    expect(seenHeaders[1]?.get('x-csrf-token')).toBe('synthetic-csrf-token')
  })
})
