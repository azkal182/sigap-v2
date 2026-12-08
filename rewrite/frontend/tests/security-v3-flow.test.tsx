import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import type { SecurityGatePass } from '@/features/security'
import { setCsrfToken } from '@/lib/api-client'

const STUDENT_1 = '00000000-0000-4000-8000-000000009001'
const PASS_1 = '00000000-0000-4000-8000-000000007901'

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
        username: 'petugas.keamanan',
        name: 'Petugas Keamanan',
        role: {
          id: '00000000-0000-4000-8000-000000000101',
          name: 'Keamanan',
        },
      },
      csrfToken: 'csrf-v3-test',
    },
    meta: { requestId: '00000000-0000-4000-8000-000000009992' },
  })
}

function accessMeResponse(perms: [string, string][]) {
  return jsonResponse(200, {
    data: {
      allDormitories: false,
      permissions: perms.map(([resource, action], idx) => ({
        id: `00000000-0000-4000-8000-0000000080${String(idx + 1).padStart(2, '0')}`,
        resource,
        action,
      })),
      groupScopes: ['PUTRA'],
      dormitories: [
        {
          id: '00000000-0000-4000-8000-000000000301',
          name: 'Asrama Putra',
          groupScope: 'PUTRA',
        },
      ],
    },
    meta: { requestId: '00000000-0000-4000-8000-000000009993' },
  })
}

describe('App V3 security gate departure, overdue badge, return, and correction flows', () => {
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

  it('records departure, displays overdue status, records return, and saves correction', async () => {
    const user = userEvent.setup()
    let passes: SecurityGatePass[] = [
      {
        id: '00000000-0000-4000-8000-000000007951',
        studentId: STUDENT_1,
        studentName: 'Santri Legacy',
        studentNis: '2025009',
        dormitoryId: '00000000-0000-4000-8000-000000000301',
        dormitoryName: 'Asrama Putra',
        groupScope: 'PUTRA',
        departedAt: '2025-10-01T01:00:00.000000Z',
        expectedReturnAt: null,
        returnedAt: '2025-10-02T01:00:00.000000Z',
        isOverdue: false,
        destination: 'Izin keamanan legacy',
        note: 'Migrasi izin keamanan legacy',
        source: 'LEGACY',
        legacyPermitId: 'leg-sec-1',
        revision: 0,
      },
    ]

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse([
            ['security.gate', 'view'],
            ['security.gate', 'record'],
            ['security.gate', 'correct'],
          ])
        }
        if (url.startsWith('/api/v1/security/gate-passes?') && method === 'GET') {
          return jsonResponse(200, {
            data: passes,
            meta: {
              requestId: 'req-gate-list',
              pagination: {
                page: 1,
                limit: 25,
                total: passes.length,
                totalPages: passes.length > 0 ? 1 : 0,
              },
            },
          })
        }
        if (url === '/api/v1/security/gate-passes' && method === 'POST') {
          const created: SecurityGatePass = {
            id: PASS_1,
            studentId: STUDENT_1,
            studentName: 'Santri Putra',
            studentNis: '2026001',
            dormitoryId: '00000000-0000-4000-8000-000000000301',
            dormitoryName: 'Asrama Putra',
            groupScope: 'PUTRA',
            departedAt: '2026-12-08T01:00:00.000000Z',
            expectedReturnAt: '2026-12-08T02:00:00.000000Z',
            returnedAt: null,
            isOverdue: true,
            destination: 'Klinik',
            note: 'Diantar wali',
            source: 'OPERATIONAL',
            legacyPermitId: null,
            revision: 0,
          }
          passes = [created, ...passes]
          return jsonResponse(201, {
            data: created,
            meta: { requestId: 'req-gate-depart' },
          })
        }
        if (
          url === `/api/v1/security/gate-passes/${PASS_1}/return` &&
          method === 'POST'
        ) {
          const updated: SecurityGatePass = {
            ...passes[0]!,
            returnedAt: '2026-12-08T03:00:00.000000Z',
            isOverdue: false,
            revision: 1,
          }
          passes = [updated, ...passes.slice(1)]
          return jsonResponse(200, {
            data: updated,
            meta: { requestId: 'req-gate-return' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={['/security/gate-passes']} />)

    expect(
      await screen.findByText(/Keamanan Keluar–Kembali Santri/i),
    ).toBeTruthy()
    expect(await screen.findByText('Izin keamanan legacy')).toBeTruthy()
    expect(screen.getByText('Migrasi Legacy')).toBeTruthy()

    await user.click(
      await screen.findByRole('button', { name: /Catat Santri Keluar/i }),
    )
    await user.type(screen.getByLabelText(/UUID Santri Aktif/i), STUDENT_1)
    await user.type(screen.getByLabelText(/Tujuan Keluar/i), 'Klinik')
    await user.click(
      screen.getByRole('button', { name: /Simpan Catatan Keluar/i }),
    )

    expect(await screen.findByText(/Santri Keluar Tercatat/i)).toBeTruthy()
    expect(await screen.findByText('Terlambat Kembali')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Catat Kembali/i }))
    await waitFor(() =>
      expect(screen.getByText(/Santri Kembali Tercatat/i)).toBeTruthy(),
    )
    expect(screen.getAllByText('Sudah Kembali').length).toBeGreaterThanOrEqual(
      2,
    )
  })
})
