import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import type { HealthVisit } from '@/features/health'
import { setCsrfToken } from '@/lib/api-client'

const STUDENT_1 = '00000000-0000-4000-8000-000000009001'
const VISIT_1 = '00000000-0000-4000-8000-000000008901'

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
        username: 'petugas.uks',
        name: 'Petugas UKS',
        role: {
          id: '00000000-0000-4000-8000-000000000101',
          name: 'KESEHATAN',
        },
      },
      csrfToken: 'csrf-v4-test',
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

describe('App V4 UKS health visits, inpatient badge, return, and unified legacy flows', () => {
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

  it('displays unified legacy visit, records new inpatient UKS visit, and marks return to dorm room', async () => {
    const user = userEvent.setup()
    let visits: HealthVisit[] = [
      {
        id: '00000000-0000-4000-8000-000000008951',
        studentId: STUDENT_1,
        studentName: 'Santri Legacy',
        studentNis: '2025009',
        dormitoryId: '00000000-0000-4000-8000-000000000301',
        dormitoryName: 'Asrama Putra',
        groupScope: 'PUTRA',
        arrivedAt: '2025-10-01T01:00:00.000000Z',
        returnedAt: '2025-10-02T01:00:00.000000Z',
        isInpatient: false,
        complaint: 'Izin kesehatan legacy',
        careNote: 'Migrasi izin kesehatan legacy',
        source: 'LEGACY',
        legacyPermitId: 'leg-uks-1',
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
            ['health.visit', 'view'],
            ['health.visit', 'record'],
            ['health.visit', 'correct'],
          ])
        }
        if (url.startsWith('/api/v1/health/visits?') && method === 'GET') {
          return jsonResponse(200, {
            data: visits,
            meta: {
              requestId: 'req-uks-list',
              pagination: {
                page: 1,
                limit: 25,
                total: visits.length,
                totalPages: visits.length > 0 ? 1 : 0,
              },
            },
          })
        }
        if (
          url.startsWith('/api/v1/health/students/lookup?') &&
          method === 'GET'
        ) {
          return jsonResponse(200, {
            data: [
              {
                id: STUDENT_1,
                nis: '2026001',
                name: 'Santri Putra',
                dormitoryId: '00000000-0000-4000-8000-000000000301',
                dormitoryName: 'Asrama Putra',
                className: 'Kelas 1A',
                groupScope: 'PUTRA',
                hasActiveHealthVisit: false,
              },
            ],
            meta: { requestId: 'req-uks-lookup' },
          })
        }
        if (url === '/api/v1/health/visits' && method === 'POST') {
          const created: HealthVisit = {
            id: VISIT_1,
            studentId: STUDENT_1,
            studentName: 'Santri Putra',
            studentNis: '2026001',
            dormitoryId: '00000000-0000-4000-8000-000000000301',
            dormitoryName: 'Asrama Putra',
            groupScope: 'PUTRA',
            arrivedAt: '2026-12-08T01:00:00.000000Z',
            returnedAt: null,
            isInpatient: true,
            complaint: 'Demam tinggi',
            careNote: 'Observasi malam',
            source: 'OPERATIONAL',
            legacyPermitId: null,
            revision: 0,
          }
          visits = [created, ...visits]
          return jsonResponse(201, {
            data: created,
            meta: { requestId: 'req-uks-create' },
          })
        }
        if (
          url === `/api/v1/health/visits/${VISIT_1}/return` &&
          method === 'POST'
        ) {
          const updated: HealthVisit = {
            ...visits[0]!,
            returnedAt: '2026-12-08T04:00:00.000000Z',
            revision: 1,
          }
          visits = [updated, ...visits.slice(1)]
          return jsonResponse(200, {
            data: updated,
            meta: { requestId: 'req-uks-return' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={['/health/visits']} />)

    expect(
      await screen.findByRole('heading', { name: /Kunjungan UKS & Rawat Inap/i }),
    ).toBeTruthy()
    expect(
      (await screen.findAllByText('Izin kesehatan legacy')).length,
    ).toBeGreaterThanOrEqual(1)
    expect(
      screen.getAllByText('Migrasi Legacy').length,
    ).toBeGreaterThanOrEqual(1)

    await user.click(
      await screen.findByRole('button', { name: /Catat Masuk UKS/i }),
    )
    await user.type(screen.getByLabelText(/Cari Santri Aktif/i), 'Santri Putra')
    await user.click(
      await screen.findByRole('option', { name: /Santri Putra \(2026001\)/i }),
    )
    await user.type(screen.getByLabelText(/Keluhan \(wajib\)/i), 'Demam tinggi')
    await user.click(
      screen.getByRole('button', { name: /Simpan Kunjungan UKS/i }),
    )

    expect(
      (await screen.findAllByText(/Kunjungan UKS Tercatat/i)).length,
    ).toBeGreaterThanOrEqual(1)
    expect(
      (await screen.findAllByText('Rawat Inap')).length,
    ).toBeGreaterThanOrEqual(1)
    expect(
      screen.getAllByText('Masih di UKS').length,
    ).toBeGreaterThanOrEqual(1)

    await user.click(screen.getAllByRole('button', { name: /Catat Kembali/i })[0]!)
    await user.click(
      await screen.findByRole('button', { name: /Ya, Catat Kembali/i }),
    )
    await waitFor(() =>
      expect(
        screen.getAllByText(/Kembali ke Kamar Tercatat/i).length,
      ).toBeGreaterThanOrEqual(1),
    )
    expect(screen.getAllByText('Sudah Kembali').length).toBeGreaterThanOrEqual(
      2,
    )

    // Verify careNote field is present in correction dialog
    await user.click(screen.getAllByRole('button', { name: /Koreksi/i })[0]!)
    expect(
      await screen.findByLabelText(/Catatan Perawatan \(opsional\)/i),
    ).toBeTruthy()
  })
})
