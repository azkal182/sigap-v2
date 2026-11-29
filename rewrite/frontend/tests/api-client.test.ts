import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiClientError, apiRequest } from '@/lib/api-client'

describe('apiRequest', () => {
  afterEach(() => {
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

  it('aborts request and throws DEPENDENCY_TIMEOUT when timeoutMs is exceeded', async () => {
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
})
