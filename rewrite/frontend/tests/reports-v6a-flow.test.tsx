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
        username: 'petugas.laporan',
        name: 'Petugas Laporan',
        role: {
          id: '00000000-0000-4000-8000-000000000101',
          name: 'AKADEMIK',
        },
      },
      csrfToken: 'csrf-v6a-test',
    },
    meta: { requestId: '00000000-0000-4000-8000-000000009992' },
  })
}

function accessMeResponse() {
  return jsonResponse(200, {
    data: {
      allDormitories: false,
      permissions: [
        {
          id: '00000000-0000-4000-8000-000000008001',
          resource: 'report-attend',
          action: 'view',
        },
        {
          id: '00000000-0000-4000-8000-000000008002',
          resource: 'dormitory.report',
          action: 'view',
        },
      ],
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

describe('App V6a academic reports dashboard, target SKS, and homeroom PDF/ZIP links', () => {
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

  it('switches between attendance report, target SKS report, and homeroom PDF/ZIP exports', async () => {
    const user = userEvent.setup()

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) return accessMeResponse()
        if (url.startsWith('/api/v1/reports/attendance')) {
          return jsonResponse(200, {
            data: {
              dateFrom: '2026-12-01',
              dateTo: '2026-12-09',
              summary: {
                totalRecords: 100,
                present: 90,
                sick: 4,
                permit: 4,
                absent: 2,
                attendancePercent: 90,
              },
              byDormitory: [
                {
                  dormitoryId: '00000000-0000-4000-8000-000000000301',
                  dormitoryName: 'Asrama Putra',
                  groupScope: 'PUTRA',
                  totalRecords: 100,
                  present: 90,
                  sick: 4,
                  permit: 4,
                  absent: 2,
                  attendancePercent: 90,
                },
              ],
              byClass: [],
            },
            meta: { requestId: 'req-rep-att' },
          })
        }
        if (url.startsWith('/api/v1/reports/academic-progress')) {
          return jsonResponse(200, {
            data: {
              summary: {
                totalStudents: 20,
                aman: 12,
                waspada: 5,
                telat: 3,
                amanPercent: 60,
                waspadaPercent: 25,
                telatPercent: 15,
                avgCompletionPercent: 72.5,
              },
              byDormitory: [],
              byTrack: [
                {
                  trackId: '00000000-0000-4000-8000-000000000401',
                  trackName: 'Fan Jurumiyah',
                  targetDays: 180,
                  totalStudents: 20,
                  aman: 12,
                  waspada: 5,
                  telat: 3,
                  avgCompletionPercent: 72.5,
                },
              ],
            },
            meta: { requestId: 'req-rep-prog' },
          })
        }
        if (url.startsWith('/api/v1/reports/homeroom')) {
          return jsonResponse(200, {
            data: {
              month: '2026-12',
              selectedClassId: '00000000-0000-4000-8000-000000000501',
              classes: [
                {
                  classId: '00000000-0000-4000-8000-000000000501',
                  className: 'Kelas 1A',
                  dormitoryName: 'Asrama Putra',
                  trackName: 'Fan Jurumiyah',
                  homeroomTeacherName: 'Ustadz Wali',
                  studentCount: 1,
                },
              ],
              students: [
                {
                  studentId: '00000000-0000-4000-8000-000000009001',
                  studentName: 'Santri Putra',
                  studentNis: '2026001',
                  present: 18,
                  sick: 1,
                  permit: 1,
                  absent: 0,
                  attendancePercent: 90,
                  passedSks: 3,
                  totalTrackSks: 4,
                  completionPercent: 75,
                  targetStatus: 'WASPADA',
                },
              ],
            },
            meta: { requestId: 'req-rep-home' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={['/reports']} />)

    expect(
      await screen.findByText(/Dashboard & Laporan Akademik/i),
    ).toBeTruthy()
    expect(await screen.findByText(/Asrama Putra \(PUTRA\)/i)).toBeTruthy()

    await user.click(screen.getByRole('tab', { name: /Target & SKS/i }))
    expect((await screen.findAllByText('Fan Jurumiyah')).length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('72.5%').length).toBeGreaterThanOrEqual(2)

    await user.click(screen.getByRole('tab', { name: /Wali Kelas & Rapor/i }))
    expect((await screen.findAllByText('Santri Putra')).length).toBeGreaterThanOrEqual(2)
    expect(screen.getAllByText('Waspada').length).toBeGreaterThanOrEqual(2)
    expect(
      screen.getByRole('link', { name: /Unduh ZIP Kelas/i }),
    ).toBeTruthy()
    expect(screen.getByRole('link', { name: /^PDF$/i })).toBeTruthy()
    expect(
      screen.getByRole('link', { name: /Unduh Rapor PDF/i }),
    ).toBeTruthy()
  })

  it('defaults attendance:view-only teachers directly to homeroom tab without hitting 403 on attendance report', async () => {
    const requestedUrls: string[] = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString()
        requestedUrls.push(url)
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return jsonResponse(200, {
            data: {
              allDormitories: false,
              permissions: [
                {
                  id: '00000000-0000-4000-8000-000000008099',
                  resource: 'attendance',
                  action: 'view',
                },
              ],
              groupScopes: ['PUTRA'],
              dormitories: [
                {
                  id: '00000000-0000-4000-8000-000000000301',
                  name: 'Asrama Putra',
                  groupScope: 'PUTRA',
                },
              ],
            },
            meta: { requestId: '00000000-0000-4000-8000-000000009994' },
          })
        }
        if (url.startsWith('/api/v1/reports/homeroom')) {
          return jsonResponse(403, {
            error: {
              code: 'FORBIDDEN',
              message: 'Akses ditolak.',
              details: [],
            },
            meta: { requestId: 'req-rep-home-403' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={['/reports']} />)

    expect(
      await screen.findByText(/Laporan Wali Kelas Tidak Tersedia/i),
    ).toBeTruthy()
    expect(screen.queryByRole('tab', { name: /Kehadiran/i })).toBeNull()
    expect(screen.queryByRole('tab', { name: /Target & SKS/i })).toBeNull()
    expect(
      screen.getByRole('tab', { name: /Wali Kelas & Rapor/i }),
    ).toBeTruthy()
    expect(
      requestedUrls.some((u) => u.includes('/api/v1/reports/attendance')),
    ).toBe(false)
    expect(
      requestedUrls.some((u) =>
        u.includes('/api/v1/reports/academic-progress'),
      ),
    ).toBe(false)
    expect(screen.queryByText(/Gagal Memuat Laporan/i)).toBeNull()
  })
})
