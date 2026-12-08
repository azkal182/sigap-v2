import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import type { TeacherAttendanceRecord } from '@/features/attendance'
import { setCsrfToken } from '@/lib/api-client'

const TA_CURRENT_ID = '00000000-0000-4000-8000-000000007801'
const TA_LEGACY_ID = '00000000-0000-4000-8000-000000007802'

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
        username: 'admin.akademik',
        name: 'Admin Akademik',
        role: {
          id: '00000000-0000-4000-8000-000000000101',
          name: 'Administrator',
        },
      },
      csrfToken: 'csrf-v2-test',
    },
    meta: { requestId: '00000000-0000-4000-8000-000000009992' },
  })
}

function accessMeResponse(perms: [string, string][]) {
  return jsonResponse(200, {
    data: {
      allDormitories: true,
      permissions: perms.map(([resource, action], idx) => ({
        id: `00000000-0000-4000-8000-0000000080${String(idx + 1).padStart(2, '0')}`,
        resource,
        action,
      })),
      groupScopes: ['PUTRA', 'PUTRI'],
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

describe('App V2 teacher attendance, substitute/override badges, legacy disclaimer, and correction flows', () => {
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

  it('lists CURRENT & LEGACY teacher attendance with override/legacy disclaimer and allows correction with expectedRevision', async () => {
    const user = userEvent.setup()
    let records: TeacherAttendanceRecord[] = [
      {
        id: TA_CURRENT_ID,
        teacherId: '00000000-0000-4000-8000-000000001001',
        teacherName: 'Ustadz Utama',
        scheduleId: '00000000-0000-4000-8000-000000003001',
        classId: '00000000-0000-4000-8000-000000000501',
        className: 'Kelas 1A',
        dormitoryId: '00000000-0000-4000-8000-000000000301',
        dormitoryName: 'Asrama Putra',
        subjectName: 'Nahwu',
        slotNumber: 1,
        dateKey: '2026-12-08',
        status: 'ABSENT',
        sourceStatus: null,
        source: 'CURRENT',
        roleInSession: 'PRIMARY',
        filledByMode: 'AUTHORIZED_OVERRIDE',
        revision: 0,
        legacyAbsentDisclaimer: false,
      },
      {
        id: TA_LEGACY_ID,
        teacherId: '00000000-0000-4000-8000-000000001002',
        teacherName: 'Ustadz Legacy',
        scheduleId: '00000000-0000-4000-8000-000000003002',
        classId: '00000000-0000-4000-8000-000000000501',
        className: 'Kelas 1A',
        dormitoryId: '00000000-0000-4000-8000-000000000301',
        dormitoryName: 'Asrama Putra',
        subjectName: 'Shorof',
        slotNumber: 2,
        dateKey: '2025-11-10',
        status: 'ABSENT',
        sourceStatus: 'ABSENT',
        source: 'LEGACY',
        roleInSession: null,
        filledByMode: null,
        revision: 0,
        legacyAbsentDisclaimer: true,
      },
    ]

    let patchPayload: Record<string, unknown> | null = null

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse([
            ['attendance', 'monitor'],
            ['attendance', 'correct'],
          ])
        }
        if (url.startsWith('/api/v1/attendance/teachers?') && method === 'GET') {
          return jsonResponse(200, {
            data: records,
            meta: {
              requestId: 'req-ta-list',
              pagination: { page: 1, limit: 25, total: 2, totalPages: 1 },
            },
          })
        }
        if (
          url === `/api/v1/attendance/teachers/${TA_CURRENT_ID}` &&
          method === 'PATCH'
        ) {
          patchPayload = JSON.parse(String(init?.body)) as Record<
            string,
            unknown
          >
          records = records.map((r) =>
            r.id === TA_CURRENT_ID
              ? { ...r, status: 'ABSENT', revision: 1 }
              : r,
          )
          return jsonResponse(200, {
            data: { updated: true },
            meta: { requestId: 'req-ta-patch' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={['/attendance/teachers']} />)

    expect(await screen.findByText('Ustadz Utama')).toBeTruthy()
    expect(screen.getByText('Ustadz Legacy')).toBeTruthy()
    expect(screen.getByText('Akses Darurat')).toBeTruthy()
    expect(
      screen.getByText(/Default ABSENT legacy bukan konfirmasi ketidakhadiran/i),
    ).toBeTruthy()

    const correctButtons = screen.getAllByRole('button', { name: /Koreksi/i })
    await user.click(correctButtons[0]!)

    expect(
      await screen.findByText(/Koreksi Kehadiran Pengajar — Ustadz Utama/i),
    ).toBeTruthy()
    await user.type(
      screen.getByLabelText(/Alasan Koreksi/i),
      'Konfirmasi izin tertulis',
    )
    await user.click(screen.getByRole('button', { name: /Simpan Koreksi/i }))

    await waitFor(() => expect(patchPayload).not.toBeNull())
    expect(patchPayload).toEqual({
      expectedRevision: 0,
      status: 'ABSENT',
      reason: 'Konfirmasi izin tertulis',
    })
    expect(
      await screen.findByText(/Koreksi Kehadiran Pengajar Tersimpan/i),
    ).toBeTruthy()
  })
})
