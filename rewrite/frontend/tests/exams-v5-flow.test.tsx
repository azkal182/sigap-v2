import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import type { ExamRegistration } from '@/features/exams'
import { setCsrfToken } from '@/lib/api-client'

const STUDENT_1 = '00000000-0000-4000-8000-000000009001'
const SKS_1 = '00000000-0000-4000-8000-000000004001'
const REG_1 = '00000000-0000-4000-8000-000000005001'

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
        username: 'petugas.ujian',
        name: 'Petugas Ujian',
        role: {
          id: '00000000-0000-4000-8000-000000000101',
          name: 'AKADEMIK',
        },
      },
      csrfToken: 'csrf-v5-test',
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

describe('App V5 exams registration, grading, correction, and legacy flows', () => {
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

  it('registers exam, records score with attempt #1, and displays legacy result badge', async () => {
    const user = userEvent.setup()
    let regs: ExamRegistration[] = [
      {
        id: '00000000-0000-4000-8000-000000005099',
        legacyId: 'leg-reg-1',
        studentId: STUDENT_1,
        studentName: 'Santri Legacy',
        studentNis: '2025009',
        dormitoryId: '00000000-0000-4000-8000-000000000301',
        dormitoryName: 'Asrama Putra',
        groupScope: 'PUTRA',
        sksVersionId: SKS_1,
        sksName: 'SKS 1 — Bab Kalam',
        sksKey: 'sks-1',
        trackId: '00000000-0000-4000-8000-000000000401',
        trackName: 'Fan Jurumiyah',
        passingGrade: 75,
        scheduledAt: '2026-10-01T02:00:00.000000Z',
        scheduledDate: '2026-10-01',
        status: 'COMPLETED',
        source: 'LEGACY',
        revision: 0,
        createdAt: '2026-10-01T02:00:00.000000Z',
        result: {
          id: '00000000-0000-4000-8000-000000006099',
          score: 88,
          passingGradeSnapshot: 75,
          passed: true,
          attemptNumber: 2,
          revision: 0,
          gradedAt: '2026-10-01T03:00:00.000000Z',
        },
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
            ['academic.registration-test', 'view'],
            ['academic.registration-test', 'create'],
            ['academic.registration-test', 'update'],
            ['academic.registration-test', 'correct'],
          ])
        }
        if (url.startsWith('/api/v1/exam-registrations?') && method === 'GET') {
          return jsonResponse(200, {
            data: regs,
            meta: {
              requestId: 'req-exam-list',
              pagination: {
                page: 1,
                limit: 25,
                total: regs.length,
                totalPages: 1,
              },
            },
          })
        }
        if (
          url.startsWith('/api/v1/exam-registrations/students/lookup?') &&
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
                trackId: '00000000-0000-4000-8000-000000000401',
                trackName: 'Fan Jurumiyah',
                groupScope: 'PUTRA',
              },
            ],
            meta: { requestId: 'req-exam-student-lookup' },
          })
        }
        if (
          url.startsWith('/api/v1/exam-registrations/sks-versions/lookup?') &&
          method === 'GET'
        ) {
          return jsonResponse(200, {
            data: [
              {
                id: SKS_1,
                name: 'SKS 1 — Bab Kalam',
                sksKey: 'sks-1',
                passingGrade: 75,
                trackId: '00000000-0000-4000-8000-000000000401',
                trackName: 'Fan Jurumiyah',
              },
            ],
            meta: { requestId: 'req-exam-sks-lookup' },
          })
        }
        if (url === '/api/v1/exam-registrations' && method === 'POST') {
          const created: ExamRegistration = {
            id: REG_1,
            legacyId: null,
            studentId: STUDENT_1,
            studentName: 'Santri Putra',
            studentNis: '2026001',
            dormitoryId: '00000000-0000-4000-8000-000000000301',
            dormitoryName: 'Asrama Putra',
            groupScope: 'PUTRA',
            sksVersionId: SKS_1,
            sksName: 'SKS 1 — Bab Kalam',
            sksKey: 'sks-1',
            trackId: '00000000-0000-4000-8000-000000000401',
            trackName: 'Fan Jurumiyah',
            passingGrade: 75,
            scheduledAt: '2026-12-09T02:00:00.000000Z',
            scheduledDate: '2026-12-09',
            status: 'PENDING',
            source: 'OPERATIONAL',
            revision: 0,
            createdAt: '2026-12-09T02:00:00.000000Z',
            result: null,
          }
          regs = [created, ...regs]
          return jsonResponse(201, {
            data: created,
            meta: { requestId: 'req-exam-create' },
          })
        }
        if (
          url === `/api/v1/exam-registrations/${REG_1}/result` &&
          method === 'PUT'
        ) {
          const updated: ExamRegistration = {
            ...regs[0]!,
            status: 'COMPLETED',
            revision: 1,
            result: {
              id: '00000000-0000-4000-8000-000000006001',
              score: 90,
              passingGradeSnapshot: 75,
              passed: true,
              attemptNumber: 1,
              revision: 0,
              gradedAt: '2026-12-09T03:00:00.000000Z',
            },
          }
          regs = [updated, ...regs.slice(1)]
          return jsonResponse(200, {
            data: updated,
            meta: { requestId: 'req-exam-grade' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={['/exams']} />)

    expect(
      await screen.findByRole('heading', {
        name: /Ujian SKS & Penilaian Santri/i,
      }),
    ).toBeTruthy()
    expect(
      (await screen.findAllByText('Migrasi Legacy')).length,
    ).toBeGreaterThanOrEqual(1)
    expect(
      screen.getAllByText('Percobaan #2').length,
    ).toBeGreaterThanOrEqual(1)

    await user.click(
      await screen.findByRole('button', { name: /Daftar Ujian/i }),
    )
    await user.type(screen.getByLabelText(/Cari Santri Aktif/i), 'Santri Putra')
    await user.click(
      await screen.findByRole('option', { name: /Santri Putra \(2026001\)/i }),
    )
    await user.type(screen.getByLabelText(/Cari Versi SKS/i), 'SKS 1')
    await user.click(
      await screen.findByRole('option', { name: /SKS 1 — Bab Kalam/i }),
    )
    await user.click(
      screen.getByRole('button', { name: /Simpan Pendaftaran/i }),
    )

    expect(
      (await screen.findAllByText(/Pendaftaran Ujian Tercatat/i)).length,
    ).toBeGreaterThanOrEqual(1)
    expect(
      (await screen.findAllByText('Menunggu Nilai')).length,
    ).toBeGreaterThanOrEqual(1)

    await user.click(screen.getAllByRole('button', { name: /Input Nilai/i })[0]!)
    await user.type(screen.getByLabelText(/Nilai \(0–100\)/i), '90')
    await user.click(screen.getByRole('button', { name: /Simpan Nilai/i }))

    await waitFor(() =>
      expect(
        screen.getAllByText(/Nilai Ujian Disimpan/i).length,
      ).toBeGreaterThanOrEqual(1),
    )
    expect(
      screen.getAllByText('Percobaan #1').length,
    ).toBeGreaterThanOrEqual(1)
  })
})
