import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import { setCsrfToken } from '@/lib/api-client'

function jsonResponse(
  status: number,
  body: unknown,
  requestId = '00000000-0000-4000-8000-000000009990',
) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json',
      'x-request-id': requestId,
    },
  })
}

function readyResponse() {
  return jsonResponse(200, {
    data: { status: 'ready' },
    meta: { requestId: '00000000-0000-4000-8000-000000009991' },
  })
}

function authMeResponse() {
  return jsonResponse(200, {
    data: {
      user: {
        id: '00000000-0000-4000-8000-000000000001',
        username: 'admin.integrasi',
        name: 'Admin Integrasi',
        role: {
          id: '00000000-0000-4000-8000-000000000101',
          name: 'ADMIN',
        },
      },
      csrfToken: 'csrf-v6b-test',
    },
    meta: { requestId: '00000000-0000-4000-8000-000000009992' },
  })
}

function accessMeResponse() {
  return jsonResponse(200, {
    data: {
      allDormitories: true,
      permissions: [
        {
          id: '00000000-0000-4000-8000-000000008001',
          resource: 'integration',
          action: 'manage',
        },
      ],
      groupScopes: ['PUTRA', 'PUTRI'],
      dormitories: [],
    },
    meta: { requestId: '00000000-0000-4000-8000-000000009993' },
  })
}

describe('App V6b integrations clients, DRY_RUN report distribution, and CSV exports', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: vi.fn(),
        removeListener: vi.fn(),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    })
  })

  afterEach(() => {
    cleanup()
    setCsrfToken(null)
    vi.restoreAllMocks()
  })

  it('creates API client with one-time token, dispatches DRY_RUN report, and shows CSV links', async () => {
    const user = userEvent.setup()

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) return accessMeResponse()
        if (url.endsWith('/api/v1/admin/integrations/clients') && method === 'GET') {
          return jsonResponse(200, {
            data: [],
            meta: { requestId: 'req-c-list' },
          })
        }
        if (url.endsWith('/api/v1/admin/integrations/clients') && method === 'POST') {
          return jsonResponse(201, {
            data: {
              client: {
                id: '00000000-0000-4000-8000-00000000c001',
                name: 'Mobile App',
                tokenPrefix: 'sgp_12345678',
                groupScopes: ['PUTRA', 'PUTRI'],
                scopes: ['students:read'],
                enabled: true,
                revokedAt: null,
                lastUsedAt: null,
                createdAt: '2026-12-09T01:00:00.000000Z',
              },
              token: 'sgp_1234567890abcdef',
            },
            meta: { requestId: 'req-c-create' },
          })
        }
        if (url.endsWith('/api/v1/admin/integrations/recipients')) {
          return jsonResponse(200, {
            data: [
              {
                id: '00000000-0000-4000-8000-00000000d001',
                name: 'Grup Putra',
                channel: 'WHATSAPP',
                maskedDestination: '****7890',
                groupScope: 'PUTRA',
                active: true,
                createdAt: '2026-12-09T01:00:00.000000Z',
              },
            ],
            meta: { requestId: 'req-r-list' },
          })
        }
        if (url.endsWith('/api/v1/admin/integrations/deliveries')) {
          return jsonResponse(200, {
            data: [],
            meta: { requestId: 'req-d-list' },
          })
        }
        if (url.endsWith('/api/v1/admin/integrations/deliveries/dispatch')) {
          return jsonResponse(200, {
            data: {
              mode: 'DRY_RUN',
              reportType: 'DAILY_ATTENDANCE',
              dispatchedCount: 1,
            },
            meta: { requestId: 'req-d-disp' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={['/admin/integrations']} />)

    expect(
      await screen.findByText(/Integrasi Eksternal & Distribusi Laporan/i),
    ).toBeTruthy()
    await user.type(
      screen.getByLabelText(/Nama Aplikasi Konsumen/i),
      'Mobile App',
    )
    await user.click(screen.getByRole('button', { name: /Buat Token API/i }))
    expect(await screen.findByText('sgp_1234567890abcdef')).toBeTruthy()

    await user.click(
      screen.getByRole('tab', { name: /Distribusi Laporan/i }),
    )
    expect(await screen.findByText('Grup Putra')).toBeTruthy()
    await user.click(
      screen.getByRole('button', { name: /Simulasi Kirim Harian/i }),
    )
    expect(
      await screen.findByText(/Simulasi \(DRY_RUN\) laporan DAILY_ATTENDANCE selesai/i),
    ).toBeTruthy()

    await user.click(screen.getByRole('tab', { name: /Ekspor CSV/i }))
    expect(
      await screen.findByRole('link', { name: /Unduh CSV Santri Aktif/i }),
    ).toBeTruthy()
  })
})
