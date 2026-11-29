import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'

describe('App F0 connection flow', () => {
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('renders loading state initially and transitions to ready with requestId', async () => {
    let resolveFetch!: (response: Response) => void
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      () =>
        new Promise<Response>((resolve) => {
          resolveFetch = resolve
        }),
    )

    render(<App />)

    expect(screen.getByRole('status').textContent).toBe('Memeriksa koneksi…')

    resolveFetch(
      new Response(
        JSON.stringify({
          data: { status: 'ready' },
          meta: { requestId: '00000000-0000-4000-8000-000000000010' },
        }),
        {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'x-request-id': '00000000-0000-4000-8000-000000000010',
          },
        },
      ),
    )

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe('Layanan tersedia')
    })
    expect(
      screen.getByText(
        'ID permintaan: 00000000-0000-4000-8000-000000000010',
      ),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: /coba lagi/i })).toBeNull()
  })

  it('shows unavailable state on failure and recovers when retry button is clicked', async () => {
    let callCount = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      callCount += 1
      if (callCount === 1) {
        return new Response(
          JSON.stringify({
            error: {
              code: 'SERVICE_UNAVAILABLE',
              message: 'Layanan belum siap.',
              details: [],
            },
            meta: { requestId: '00000000-0000-4000-8000-000000000011' },
          }),
          {
            status: 503,
            headers: {
              'content-type': 'application/json',
              'x-request-id': '00000000-0000-4000-8000-000000000011',
            },
          },
        )
      }
      return new Response(
        JSON.stringify({
          data: { status: 'ready' },
          meta: { requestId: '00000000-0000-4000-8000-000000000012' },
        }),
        {
          status: 200,
          headers: {
            'content-type': 'application/json',
            'x-request-id': '00000000-0000-4000-8000-000000000012',
          },
        },
      )
    })

    const user = userEvent.setup()
    render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe(
        'Layanan belum tersedia',
      )
    })
    expect(
      screen.getByText(
        'ID permintaan: 00000000-0000-4000-8000-000000000011',
      ),
    ).toBeTruthy()

    const retryButton = screen.getByRole('button', { name: /coba lagi/i })
    await user.click(retryButton)

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe('Layanan tersedia')
    })
    expect(callCount).toBe(2)
    expect(
      screen.getByText(
        'ID permintaan: 00000000-0000-4000-8000-000000000012',
      ),
    ).toBeTruthy()
    expect(screen.queryByRole('button', { name: /coba lagi/i })).toBeNull()
  })

  it('aborts in-flight initial readiness request cleanly when unmounted', async () => {
    let capturedSignal: AbortSignal | undefined
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input: RequestInfo | URL, init?: RequestInit) => {
        capturedSignal = init?.signal ?? undefined
        return new Promise<Response>(() => {
          // intentionally pending until unmount
        })
      },
    )

    const { unmount } = render(<App />)

    expect(capturedSignal).toBeDefined()
    expect(capturedSignal?.aborted).toBe(false)

    unmount()

    expect(capturedSignal?.aborted).toBe(true)
  })

  it('aborts in-flight retry request cleanly when component is unmounted during retry', async () => {
    const signals: Array<AbortSignal | undefined> = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (_input: RequestInfo | URL, init?: RequestInit) => {
        signals.push(init?.signal ?? undefined)
        if (signals.length === 1) {
          return Promise.resolve(
            new Response(
              JSON.stringify({
                error: {
                  code: 'SERVICE_UNAVAILABLE',
                  message: 'Layanan belum siap.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000000021' },
              }),
              {
                status: 503,
                headers: {
                  'content-type': 'application/json',
                  'x-request-id': '00000000-0000-4000-8000-000000000021',
                },
              },
            ),
          )
        }
        return new Promise<Response>(() => {
          // second request (retry) remains in-flight when unmounted
        })
      },
    )

    const user = userEvent.setup()
    const { unmount } = render(<App />)

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe(
        'Layanan belum tersedia',
      )
    })

    const retryButton = screen.getByRole('button', { name: /coba lagi/i })
    await user.click(retryButton)

    await waitFor(() => {
      expect(screen.getByRole('status').textContent).toBe('Memeriksa koneksi…')
    })
    expect(signals.length).toBe(2)
    expect(signals[1]).toBeDefined()
    expect(signals[1]?.aborted).toBe(false)

    unmount()

    expect(signals[1]?.aborted).toBe(true)
  })
})
