import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import type { AcademicStructure } from '@/features/academic'
import {
  getTodayJakartaDate,
  getTodayJakartaDayOfWeek,
  isScheduleEffectiveOnJakartaDate,
  type AttendanceCorrectionRecord,
  type AttendanceMonitorItem,
  type AttendancePreviewData,
  type StudentAttendanceHistoryItem,
} from '@/features/attendance'
import { setCsrfToken } from '@/lib/api-client'

const DORM_1_ID = '00000000-0000-4000-8000-000000000301'
const TRACK_1_ID = '00000000-0000-4000-8000-000000000401'
const CLASS_1_ID = '00000000-0000-4000-8000-000000000501'
const SUBJECT_1_ID = '00000000-0000-4000-8000-000000000601'
const TEACHER_1_ID = '00000000-0000-4000-8000-000000001001'
const SLOT_1_ID = '00000000-0000-4000-8000-000000002001'
const SCHEDULE_1_ID = '00000000-0000-4000-8000-000000003001'
const SCHEDULE_2_ID = '00000000-0000-4000-8000-000000003002'
const SCHEDULE_3_ID = '00000000-0000-4000-8000-000000003003'
const STUDENT_A_ID = '00000000-0000-4000-8000-000000009001'
const STUDENT_B_ID = '00000000-0000-4000-8000-000000009002'
const STUDENT_C_ID = '00000000-0000-4000-8000-000000009003'
const REC_1_ID = '00000000-0000-4000-8000-000000007001'
const REC_2_ID = '00000000-0000-4000-8000-000000007002'
const REC_3_ID = '00000000-0000-4000-8000-000000007003'
const SESSION_1_ID = '00000000-0000-4000-8000-000000006001'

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

function authMeResponse(name = 'Ustadz Pengajar', roleName = 'PENGAJAR') {
  return jsonResponse(200, {
    data: {
      user: {
        id: '00000000-0000-4000-8000-000000000001',
        username: 'ustadz.pengajar',
        name,
        role: {
          id: '00000000-0000-4000-8000-000000000101',
          name: roleName,
        },
      },
      csrfToken: 'csrf-v1-test',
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
        { id: DORM_1_ID, name: 'Asrama Al-Faruq', groupScope: 'PUTRA' },
      ],
    },
    meta: { requestId: '00000000-0000-4000-8000-000000009993' },
  })
}

function sampleStructure(): AcademicStructure {
  return {
    id: DORM_1_ID,
    name: 'Asrama Al-Faruq',
    groupScope: 'PUTRA',
    level: 1,
    tracks: [
      {
        id: TRACK_1_ID,
        name: 'Fan Jurumiyah',
        targetDays: 180,
        level: 1,
        dormitoryLevel: 1,
        classes: [
          {
            id: CLASS_1_ID,
            name: 'Kelas 1A',
            active: true,
            teacherName: 'Ustadz Ahmad',
            homeroomTeacherId: null,
            homeroomTeacherName: null,
          },
        ],
        subjects: [{ id: SUBJECT_1_ID, name: 'Nahwu Dasar' }],
        sks: [],
      },
    ],
  }
}

describe('App V1 attendance entry, corrections, monitoring, student history, and access control flows', () => {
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

  it('supports teacher/substitute schedule entry, legacy permit default & override, permitConflict, required status validation, submit, and legacy empty alreadySubmitted', async () => {
    const user = userEvent.setup()
    const todayDate = getTodayJakartaDate()
    const todayDay = getTodayJakartaDayOfWeek()

    let previewData: AttendancePreviewData = {
      scheduleId: SCHEDULE_1_ID,
      date: todayDate,
      alreadySubmitted: false,
      records: [
        {
          recordId: null,
          studentId: STUDENT_A_ID,
          name: 'Santri Ali',
          status: null,
          revision: null,
          defaultSource: null,
          permitConflict: false,
        },
        {
          recordId: null,
          studentId: STUDENT_B_ID,
          name: 'Santri Budi',
          status: 'PERMIT',
          revision: null,
          defaultSource: 'LEGACY_PERMIT',
          permitConflict: false,
        },
        {
          recordId: null,
          studentId: STUDENT_C_ID,
          name: 'Santri Candra',
          status: null,
          revision: null,
          defaultSource: null,
          permitConflict: true,
        },
      ],
    }

    let submittedPayload: Record<string, unknown> | null = null

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse([
            ['teacher.schedule', 'view'],
            ['attendance', 'view'],
            ['attendance', 'create'],
            ['attendance', 'correct'],
            ['student', 'view'],
          ])
        }
        if (url.startsWith('/api/v1/schedules') && method === 'GET') {
          return jsonResponse(200, {
            data: [
              {
                id: SCHEDULE_1_ID,
                classId: CLASS_1_ID,
                className: 'Kelas 1A',
                dormitoryId: DORM_1_ID,
                dormitoryName: 'Asrama Al-Faruq',
                groupScope: 'PUTRA',
                subjectId: SUBJECT_1_ID,
                subjectName: 'Nahwu Dasar',
                teacherId: TEACHER_1_ID,
                teacherName: 'Ustadz Ahmad',
                slotId: SLOT_1_ID,
                slotNumber: 1,
                startTime: '07:00',
                endTime: '08:00',
                dayOfWeek: todayDay,
                active: true,
                validFrom: '2026-01-01T00:00:00',
                validTo: null,
                timeBasis: 'ASIA_JAKARTA',
                invalidInterval: false,
                endedAt: null,
                effectiveFrom: '2026-01-01T00:00:00Z',
                sourceScheduleId: null,
              },
            ],
            meta: {
              requestId: 'req-sched',
              pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
            },
          })
        }
        if (url.startsWith('/api/v1/attendance/preview') && method === 'GET') {
          if (url.includes(SCHEDULE_2_ID)) {
            return jsonResponse(200, {
              data: {
                scheduleId: SCHEDULE_2_ID,
                date: todayDate,
                alreadySubmitted: true,
                records: [],
              } satisfies AttendancePreviewData,
              meta: { requestId: 'req-preview-legacy-empty' },
            })
          }
          return jsonResponse(200, {
            data: previewData,
            meta: { requestId: 'req-preview' },
          })
        }
        if (url === '/api/v1/attendance' && method === 'POST') {
          submittedPayload = JSON.parse(String(init?.body)) as Record<
            string,
            unknown
          >
          previewData = {
            scheduleId: SCHEDULE_1_ID,
            date: todayDate,
            alreadySubmitted: true,
            records: [
              {
                recordId: REC_1_ID,
                studentId: STUDENT_A_ID,
                name: 'Santri Ali',
                status: 'SICK',
                revision: 0,
                defaultSource: null,
                permitConflict: false,
              },
              {
                recordId: REC_2_ID,
                studentId: STUDENT_B_ID,
                name: 'Santri Budi',
                status: 'PRESENT',
                revision: 0,
                defaultSource: 'LEGACY_PERMIT',
                permitConflict: false,
              },
              {
                recordId: REC_3_ID,
                studentId: STUDENT_C_ID,
                name: 'Santri Candra',
                status: 'ABSENT',
                revision: 0,
                defaultSource: null,
                permitConflict: false,
              },
            ],
          }
          return jsonResponse(201, {
            data: { id: SESSION_1_ID },
            meta: { requestId: 'req-submit-201' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={['/attendance']} />)

    // Today's schedule shown, open attendance preview
    expect(await screen.findByText(/Nahwu Dasar — Kelas 1A/i)).toBeTruthy()
    await user.click(screen.getByRole('link', { name: /Buka Absensi/i }))

    expect(await screen.findByText('Santri Ali')).toBeTruthy()
    expect(screen.getByText(/Pilihan Awal: Izin Legacy/i)).toBeTruthy()
    expect(screen.getByText(/Konflik Izin — Wajib Pilih/i)).toBeTruthy()

    // Santri Budi pre-selected as Izin (PERMIT)
    const budiGroup = screen.getByRole('radiogroup', {
      name: /Status absensi Santri Budi/i,
    })
    expect(
      within(budiGroup)
        .getByRole('radio', { name: 'Izin' })
        .getAttribute('aria-checked'),
    ).toBe('true')

    // Trying to submit with unselected students fails validation
    await user.click(
      screen.getByRole('button', { name: /Simpan Absensi \(3 Santri\)/i }),
    )
    expect(
      await screen.findByText(/Masih ada 2 santri belum dipilih/i),
    ).toBeTruthy()
    expect(submittedPayload).toBeNull()

    // Select Santri Ali -> Sakit, override Santri Budi -> Hadir, select Santri Candra -> Tidak Hadir
    await user.click(
      within(
        screen.getByRole('radiogroup', { name: /Status absensi Santri Ali/i }),
      ).getByRole('radio', { name: 'Sakit' }),
    )
    await user.click(
      within(budiGroup).getByRole('radio', { name: 'Hadir' }),
    )
    await user.click(
      within(
        screen.getByRole('radiogroup', {
          name: /Status absensi Santri Candra/i,
        }),
      ).getByRole('radio', { name: 'Tidak Hadir' }),
    )

    await user.click(
      screen.getByRole('button', { name: /Simpan Absensi \(3 Santri\)/i }),
    )

    expect(await screen.findByText(/Absensi Berhasil Disimpan/i)).toBeTruthy()
    expect(
      await screen.findByText(/Absensi Hari Ini Sudah Terisi/i),
    ).toBeTruthy()
    expect(submittedPayload).toMatchObject({
      scheduleId: SCHEDULE_1_ID,
      date: todayDate,
      records: [
        { studentId: STUDENT_A_ID, status: 'SICK', note: null },
        { studentId: STUDENT_B_ID, status: 'PRESENT', note: null },
        { studentId: STUDENT_C_ID, status: 'ABSENT', note: null },
      ],
    })

    // Legacy empty alreadySubmitted directs user to corrections / history
    cleanup()
    render(<App initialEntries={[`/attendance/take/${SCHEDULE_2_ID}`]} />)
    expect(
      await screen.findByText(/berasal dari|data riwayat legacy/i),
    ).toBeTruthy()
    expect(
      screen.getByRole('link', { name: /Buka Koreksi Absensi/i }),
    ).toBeTruthy()
    expect(
      screen.getByRole('link', { name: /Lihat Riwayat Santri/i }),
    ).toBeTruthy()
  })

  it('reuses idempotencyKey only for identical payload after timeout and reloads on 409 concurrent submit', async () => {
    const user = userEvent.setup()
    const todayDate = getTodayJakartaDate()
    let submitCount = 0
    const seenKeys: string[] = []
    let submittedNow = false

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse([
            ['attendance', 'view'],
            ['attendance', 'create'],
          ])
        }
        if (url.startsWith('/api/v1/attendance/preview') && method === 'GET') {
          return jsonResponse(200, {
            data: {
              scheduleId: SCHEDULE_1_ID,
              date: todayDate,
              alreadySubmitted: submittedNow,
              records: [
                {
                  recordId: submittedNow ? REC_1_ID : null,
                  studentId: STUDENT_A_ID,
                  name: 'Santri Ali',
                  status: submittedNow ? 'PRESENT' : null,
                  revision: submittedNow ? 0 : null,
                  defaultSource: null,
                  permitConflict: false,
                },
              ],
            } satisfies AttendancePreviewData,
            meta: { requestId: 'req-prev' },
          })
        }
        if (url === '/api/v1/attendance' && method === 'POST') {
          submitCount += 1
          const body = JSON.parse(String(init?.body)) as {
            idempotencyKey: string
          }
          seenKeys.push(body.idempotencyKey)

          if (submitCount === 1 || submitCount === 2) {
            return jsonResponse(504, {
              error: {
                code: 'DEPENDENCY_TIMEOUT',
                message: 'Batas waktu server habis.',
              },
              meta: { requestId: `req-timeout-${submitCount}` },
            })
          }
          // Attempt 3: concurrent substitute teacher already saved -> 409 triggers reload
          submittedNow = true
          return jsonResponse(409, {
            error: {
              code: 'CONFLICT',
              message: 'Absensi jadwal ini sudah diisi pengajar lain.',
            },
            meta: { requestId: 'req-concurrent-409' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={[`/attendance/take/${SCHEDULE_1_ID}`]} />)

    expect(await screen.findByText('Santri Ali')).toBeTruthy()
    const aliGroup = screen.getByRole('radiogroup', {
      name: /Status absensi Santri Ali/i,
    })

    // Pick Hadir -> submit 1 hits 504 timeout
    await user.click(within(aliGroup).getByRole('radio', { name: 'Hadir' }))
    await user.click(
      screen.getByRole('button', { name: /Simpan Absensi \(1 Santri\)/i }),
    )
    expect(
      await screen.findByText(
        /Status Penyimpanan Absensi Belum Dapat Dipastikan/i,
      ),
    ).toBeTruthy()
    expect(
      screen.getByRole('button', { name: /Periksa Status Terbaru/i }),
    ).toBeTruthy()

    // Retry IDENTICAL payload -> must send SAME idempotencyKey
    await user.click(
      screen.getByRole('button', { name: /Simpan Absensi \(1 Santri\)/i }),
    )
    await waitFor(() => {
      expect(seenKeys.length).toBe(2)
    })
    expect(seenKeys[1]).toBe(seenKeys[0])

    // Change payload to Sakit -> must generate DIFFERENT idempotencyKey, then 409 reloads preview!
    await user.click(within(aliGroup).getByRole('radio', { name: 'Sakit' }))
    await user.click(
      screen.getByRole('button', { name: /Simpan Absensi \(1 Santri\)/i }),
    )

    expect(
      await screen.findByText(/Absensi Tidak Disimpan — Keadaan Berubah/i),
    ).toBeTruthy()
    expect(
      await screen.findByText(/Absensi Hari Ini Sudah Terisi/i),
    ).toBeTruthy()
    expect(seenKeys.length).toBe(3)
    expect(seenKeys[2]).not.toBe(seenKeys[0])
  })

  it('supports AttendanceCorrectionsPage with separate duplicate legacy records, expectedRevision 409 reload, and correction without dormitory:view', async () => {
    const user = userEvent.setup()
    let revision = 0
    let patchCalls = 0
    const sentRevisions: number[] = []

    const buildRecords = (): AttendanceCorrectionRecord[] => [
      {
        recordId: REC_1_ID,
        studentId: STUDENT_A_ID,
        name: 'Santri Ali',
        status: revision === 0 ? 'ABSENT' : 'SICK',
        revision,
        sessionId: null,
        scheduleId: SCHEDULE_1_ID,
        slotNumber: 1,
        source: 'LEGACY',
        needsReconciliation: true,
      },
      {
        recordId: REC_2_ID,
        studentId: STUDENT_A_ID,
        name: 'Santri Ali',
        status: 'PRESENT',
        revision: 0,
        sessionId: null,
        scheduleId: SCHEDULE_1_ID,
        slotNumber: 1,
        source: 'LEGACY',
        needsReconciliation: true,
      },
    ]

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me'))
          return authMeResponse('Petugas Koreksi', 'ADMIN')
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse([
            ['dormitory', 'view'],
            ['attendance', 'correct'],
          ])
        }
        if (url === `/api/v1/dormitories/${DORM_1_ID}/structure`) {
          return jsonResponse(200, {
            data: sampleStructure(),
            meta: { requestId: 'req-struct' },
          })
        }
        if (
          url.startsWith('/api/v1/attendance/correction-records') &&
          method === 'GET'
        ) {
          return jsonResponse(200, {
            data: buildRecords(),
            meta: {
              requestId: 'req-corr-list',
              pagination: { page: 1, limit: 25, total: 2, totalPages: 1 },
            },
          })
        }
        if (
          url === `/api/v1/attendance/records/${REC_1_ID}` &&
          method === 'PATCH'
        ) {
          patchCalls += 1
          const body = JSON.parse(String(init?.body)) as {
            expectedRevision: number
            status: string
            reason: string
          }
          sentRevisions.push(body.expectedRevision)
          if (patchCalls === 1) {
            revision = 1
            return jsonResponse(409, {
              error: {
                code: 'CONFLICT',
                message: 'Revisi record absensi sudah berubah.',
              },
              meta: { requestId: 'req-corr-409' },
            })
          }
          revision = 2
          return jsonResponse(200, {
            data: { id: REC_1_ID },
            meta: { requestId: 'req-corr-200' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={['/attendance/corrections']} />)

    // Select dormitory & class
    await user.click(await screen.findByLabelText(/^Asrama$/i))
    await user.click(
      await screen.findByRole('option', { name: /Asrama Al-Faruq \(PUTRA\)/i }),
    )
    await waitFor(() => {
      const clsBtn = screen.getByLabelText(/^Kelas$/i) as HTMLButtonElement
      expect(clsBtn.disabled).toBe(false)
    })
    await user.click(screen.getByLabelText(/^Kelas$/i))
    await user.click(await screen.findByRole('option', { name: /Kelas 1A/i }))
    await user.click(
      screen.getByRole('button', { name: /Tampilkan Record Koreksi/i }),
    )

    // Both duplicate legacy records rendered separately with needsReconciliation badges
    expect((await screen.findAllByText('Santri Ali')).length).toBe(2)
    expect(screen.getByText(new RegExp(REC_1_ID))).toBeTruthy()
    expect(screen.getByText(new RegExp(REC_2_ID))).toBeTruthy()
    expect(
      screen.getAllByText(/Perlu Rekonsiliasi \(Data Ganda\)/i).length,
    ).toBe(2)

    // Attempt 1 on REC_1_ID hits 409 -> reloads updated Rev. 1
    const correctButtons = screen.getAllByRole('button', { name: /^Koreksi$/i })
    await user.click(correctButtons[0]!)
    await user.click(screen.getByLabelText(/Status Baru/i))
    await user.click(await screen.findByRole('option', { name: 'Hadir' }))
    await user.type(
      screen.getByLabelText(/Alasan Koreksi/i),
      'Verifikasi ulang daftar hadir',
    )
    await user.click(screen.getByRole('button', { name: /Simpan Koreksi/i }))

    expect(
      await screen.findByText(/Konflik Revisi — Data Absensi Telah Berubah/i),
    ).toBeTruthy()
    expect(await screen.findByText('Rev. 1')).toBeTruthy()

    // Attempt 2 sends expectedRevision: 1 -> succeeds
    const correctButtons2 = screen.getAllByRole('button', {
      name: /^Koreksi$/i,
    })
    await user.click(correctButtons2[0]!)
    await user.type(
      screen.getByLabelText(/Alasan Koreksi/i),
      'Konfirmasi ulang revisi 1',
    )
    await user.click(screen.getByRole('button', { name: /Simpan Koreksi/i }))

    expect(
      await screen.findByText(/Koreksi Absensi Berhasil Disimpan/i),
    ).toBeTruthy()
    expect(sentRevisions).toEqual([0, 1])

    // Without dormitory:view -> direct Class UUID input fallback is rendered cleanly
    cleanup()
    vi.restoreAllMocks()
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse([['attendance', 'correct']])
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )
    render(<App initialEntries={['/attendance/corrections']} />)
    expect(await screen.findByLabelText(/UUID Kelas/i)).toBeTruthy()
  })

  it('guards AttendanceMonitorPage by attendance:monitor and displays OPEN, SAVED, NEEDS_RECONCILIATION with pagination', async () => {
    const user = userEvent.setup()

    // Partial actor without attendance:monitor -> blocked & hidden in Sidebar
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse([
            ['attendance', 'view'],
            ['attendance', 'create'],
          ])
        }
        return jsonResponse(403, {
          error: { code: 'FORBIDDEN', message: 'Akses ditolak.' },
          meta: { requestId: 'req-403' },
        })
      },
    )

    render(<App initialEntries={['/attendance/monitor']} />)
    expect(
      await screen.findByText(/Akses Monitoring Absensi Ditolak/i),
    ).toBeTruthy()
    const absensiGroup = screen
      .getByText('Absensi & Kehadiran')
      .closest('[data-slot="sidebar-group"]')
    expect(absensiGroup).not.toBeNull()
    expect(
      within(absensiGroup as HTMLElement).queryByRole('link', {
        name: /Monitoring Absensi/i,
      }),
    ).toBeNull()
    expect(
      within(absensiGroup as HTMLElement).getByRole('link', {
        name: /Isi Absensi/i,
      }),
    ).toBeTruthy()

    cleanup()
    vi.restoreAllMocks()

    // Authorized monitor actor -> sees OPEN, SAVED, NEEDS_RECONCILIATION + pagination
    const page1Items: AttendanceMonitorItem[] = [
      {
        scheduleId: SCHEDULE_1_ID,
        classId: CLASS_1_ID,
        className: 'Kelas 1A',
        dormitoryId: DORM_1_ID,
        dormitoryName: 'Asrama Al-Faruq',
        subjectName: 'Nahwu Dasar',
        teacherName: 'Ustadz Ahmad',
        slotNumber: 1,
        state: 'OPEN',
      },
      {
        scheduleId: SCHEDULE_2_ID,
        classId: CLASS_1_ID,
        className: 'Kelas 1A',
        dormitoryId: DORM_1_ID,
        dormitoryName: 'Asrama Al-Faruq',
        subjectName: 'Shorof Dasar',
        teacherName: 'Ustadz Bilal',
        slotNumber: 2,
        state: 'SAVED',
      },
    ]
    const page2Items: AttendanceMonitorItem[] = [
      {
        scheduleId: SCHEDULE_3_ID,
        classId: CLASS_1_ID,
        className: 'Kelas 1A',
        dormitoryId: DORM_1_ID,
        dormitoryName: 'Asrama Al-Faruq',
        subjectName: 'Fiqih',
        teacherName: 'Ustadz Hasan',
        slotNumber: 3,
        state: 'NEEDS_RECONCILIATION',
      },
    ]

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me'))
          return authMeResponse('Petugas Monitor', 'ADMIN')
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse([
            ['attendance', 'monitor'],
            ['attendance', 'correct'],
          ])
        }
        if (url.startsWith('/api/v1/attendance/monitor')) {
          const parsed = new URL(url, 'http://localhost')
          const page = Number(parsed.searchParams.get('page') ?? '1')
          return jsonResponse(200, {
            data: page === 1 ? page1Items : page2Items,
            meta: {
              requestId: `req-mon-p${page}`,
              pagination: { page, limit: 25, total: 3, totalPages: 2 },
            },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={['/attendance/monitor']} />)

    expect(await screen.findByText('Nahwu Dasar')).toBeTruthy()
    expect(screen.getAllByText(/Belum Diisi \(OPEN\)/i).length).toBeGreaterThan(
      0,
    )
    expect(
      screen.getAllByText(/Sudah Tersimpan \(SAVED\)/i).length,
    ).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: /Berikutnya/i }))
    expect(await screen.findByText('Fiqih')).toBeTruthy()
    expect(
      screen.getAllByText(/Perlu Rekonsiliasi \(NEEDS_RECONCILIATION\)/i).length,
    ).toBeGreaterThan(0)
  })

  it('displays paginated operational and duplicate legacy attendance history on StudentDetailPage', async () => {
    const user = userEvent.setup()

    const page1History: StudentAttendanceHistoryItem[] = [
      {
        id: REC_1_ID,
        scheduleId: SCHEDULE_1_ID,
        classId: CLASS_1_ID,
        className: 'Kelas 1A',
        dormitoryId: DORM_1_ID,
        dormitoryName: 'Asrama Al-Faruq',
        subjectName: 'Nahwu Dasar',
        slotNumber: 1,
        dateKey: '2026-12-05',
        status: 'PRESENT',
        sourceStatus: null,
        revision: 0,
        autoFromPermit: false,
        needsReconciliation: false,
      },
      {
        id: REC_2_ID,
        scheduleId: SCHEDULE_2_ID,
        classId: CLASS_1_ID,
        className: 'Kelas 1A',
        dormitoryId: DORM_1_ID,
        dormitoryName: 'Asrama Al-Faruq',
        subjectName: 'Shorof Dasar',
        slotNumber: 2,
        dateKey: '2025-11-10',
        status: 'PERMIT',
        sourceStatus: 'ABSENT',
        revision: 1,
        autoFromPermit: true,
        needsReconciliation: true,
      },
    ]

    const page2History: StudentAttendanceHistoryItem[] = [
      {
        id: REC_3_ID,
        scheduleId: SCHEDULE_2_ID,
        classId: CLASS_1_ID,
        className: 'Kelas 1A',
        dormitoryId: DORM_1_ID,
        dormitoryName: 'Asrama Al-Faruq',
        subjectName: 'Shorof Dasar',
        slotNumber: 2,
        dateKey: '2025-11-10',
        status: 'SICK',
        sourceStatus: 'SICK',
        revision: 0,
        autoFromPermit: false,
        needsReconciliation: true,
      },
    ]

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse([['student', 'view']])
        }
        if (url === `/api/v1/students/${STUDENT_A_ID}`) {
          return jsonResponse(200, {
            data: {
              id: STUDENT_A_ID,
              nis: '2025001',
              name: 'Santri Ali',
              externalMemberId: 'MEM-001',
              groupScope: 'PUTRA',
              status: 'ACTIVE',
              dormitory: { id: DORM_1_ID, name: 'Asrama Al-Faruq' },
              class: {
                id: CLASS_1_ID,
                name: 'Kelas 1A',
                track: { id: TRACK_1_ID, name: 'Fan Jurumiyah' },
              },
            },
            meta: { requestId: 'req-student' },
          })
        }
        if (url.startsWith(`/api/v1/students/${STUDENT_A_ID}/history`)) {
          return jsonResponse(200, {
            data: [],
            meta: {
              requestId: 'req-hist',
              pagination: { page: 1, limit: 25, total: 0, totalPages: 0 },
            },
          })
        }
        if (
          url.startsWith(`/api/v1/students/${STUDENT_A_ID}/attendance-history`)
        ) {
          const parsed = new URL(url, 'http://localhost')
          const page = Number(parsed.searchParams.get('page') ?? '1')
          return jsonResponse(200, {
            data: page === 1 ? page1History : page2History,
            meta: {
              requestId: `req-att-hist-p${page}`,
              pagination: { page, limit: 25, total: 3, totalPages: 2 },
            },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={[`/students/${STUDENT_A_ID}`]} />)

    await user.click(await screen.findByRole('tab', { name: /Kehadiran/i }))

    expect(await screen.findByText(/Riwayat Absensi Santri/i)).toBeTruthy()
    expect(await screen.findByText('Nahwu Dasar — Kelas 1A')).toBeTruthy()
    expect(screen.getByText(/Dari Izin/i)).toBeTruthy()
    expect(screen.getByText(/Perlu Rekonsiliasi \(Data Ganda\)/i)).toBeTruthy()
    expect(screen.getByText(/Status awal legacy:/i)).toBeTruthy()

    // Paginate to page 2 inside Riwayat Absensi Santri card -> displays second duplicate legacy record separately
    const attendanceCard = screen
      .getByText(/Riwayat Absensi Santri/i)
      .closest('[data-slot="card"]') as HTMLElement
    await user.click(
      within(attendanceCard).getByRole('button', { name: /Berikutnya/i }),
    )
    expect(await screen.findByText(new RegExp(REC_3_ID))).toBeTruthy()
    expect(screen.getByText('Sakit')).toBeTruthy()
  })

  it('preserves draft selections and notes across preview reloads and uncertain submit status checks, reusing idempotencyKey', async () => {
    const user = userEvent.setup()
    const todayDate = getTodayJakartaDate()
    let previewCalls = 0
    let submitCalls = 0
    const submitPayloads: Array<{
      idempotencyKey: string
      records: Array<{ studentId: string; status: string; note: string | null }>
    }> = []

    const openPreview: AttendancePreviewData = {
      scheduleId: SCHEDULE_1_ID,
      date: todayDate,
      alreadySubmitted: false,
      records: [
        {
          recordId: null,
          studentId: STUDENT_A_ID,
          name: 'Santri Ali',
          status: null,
          revision: null,
          defaultSource: null,
          permitConflict: false,
        },
        {
          recordId: null,
          studentId: STUDENT_B_ID,
          name: 'Santri Budi',
          status: 'PERMIT',
          revision: null,
          defaultSource: 'LEGACY_PERMIT',
          permitConflict: false,
        },
      ],
    }

    let submitted = false

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse([
            ['attendance', 'view'],
            ['attendance', 'create'],
          ])
        }
        if (url.startsWith('/api/v1/attendance/preview') && method === 'GET') {
          previewCalls += 1
          return jsonResponse(200, {
            data: submitted
              ? {
                  ...openPreview,
                  alreadySubmitted: true,
                  records: [
                    {
                      recordId: REC_1_ID,
                      studentId: STUDENT_A_ID,
                      name: 'Santri Ali',
                      status: 'SICK',
                      revision: 0,
                      defaultSource: null,
                      permitConflict: false,
                    },
                    {
                      recordId: REC_2_ID,
                      studentId: STUDENT_B_ID,
                      name: 'Santri Budi',
                      status: 'PRESENT',
                      revision: 0,
                      defaultSource: 'LEGACY_PERMIT',
                      permitConflict: false,
                    },
                  ],
                }
              : openPreview,
            meta: { requestId: `req-preview-${previewCalls}` },
          })
        }
        if (url === '/api/v1/attendance' && method === 'POST') {
          submitCalls += 1
          const parsed = JSON.parse(String(init?.body)) as {
            idempotencyKey: string
            records: Array<{
              studentId: string
              status: string
              note: string | null
            }>
          }
          submitPayloads.push(parsed)
          if (submitCalls === 1) {
            return jsonResponse(504, {
              error: {
                code: 'DEPENDENCY_TIMEOUT',
                message: 'Timeout saat menyimpan absensi.',
              },
              meta: { requestId: 'req-submit-timeout' },
            })
          }
          submitted = true
          return jsonResponse(201, {
            data: { id: SESSION_1_ID },
            meta: { requestId: 'req-submit-retry-201' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={[`/attendance/take/${SCHEDULE_1_ID}`]} />)

    expect(await screen.findByText('Santri Ali')).toBeTruthy()
    expect(previewCalls).toBe(1)

    // Edit selections and note
    await user.click(
      within(
        screen.getByRole('radiogroup', { name: /Status absensi Santri Ali/i }),
      ).getByRole('radio', { name: 'Sakit' }),
    )
    const aliNoteInput = document.getElementById(
      `attendance-note-${STUDENT_A_ID}`,
    ) as HTMLInputElement
    await user.type(aliNoteInput, 'Istirahat di asrama')

    await user.click(
      within(
        screen.getByRole('radiogroup', { name: /Status absensi Santri Budi/i }),
      ).getByRole('radio', { name: 'Hadir' }),
    )

    // Manual reload must preserve selections & note
    await user.click(screen.getByRole('button', { name: /Muat Ulang/i }))
    await waitFor(() => expect(previewCalls).toBe(2))
    expect(
      within(
        screen.getByRole('radiogroup', { name: /Status absensi Santri Ali/i }),
      )
        .getByRole('radio', { name: 'Sakit' })
        .getAttribute('aria-checked'),
    ).toBe('true')
    expect(aliNoteInput.value).toBe('Istirahat di asrama')
    expect(
      within(
        screen.getByRole('radiogroup', { name: /Status absensi Santri Budi/i }),
      )
        .getByRole('radio', { name: 'Hadir' })
        .getAttribute('aria-checked'),
    ).toBe('true')

    // First submit returns 504 -> uncertain outcome
    await user.click(
      screen.getByRole('button', { name: /Simpan Absensi \(2 Santri\)/i }),
    )
    expect(
      await screen.findByText(/Status Penyimpanan Absensi Belum Dapat Dipastikan/i),
    ).toBeTruthy()

    // Check latest status ("Periksa Status Terbaru") -> still open, draft must stay intact
    await user.click(
      screen.getByRole('button', { name: /Periksa Status Terbaru/i }),
    )
    await waitFor(() => expect(previewCalls).toBe(3))
    expect(aliNoteInput.value).toBe('Istirahat di asrama')
    expect(
      within(
        screen.getByRole('radiogroup', { name: /Status absensi Santri Ali/i }),
      )
        .getByRole('radio', { name: 'Sakit' })
        .getAttribute('aria-checked'),
    ).toBe('true')

    // Retry submit -> must reuse exact same idempotencyKey and payload
    await user.click(
      screen.getByRole('button', { name: /Simpan Absensi \(2 Santri\)/i }),
    )
    expect(await screen.findByText(/Absensi Berhasil Disimpan/i)).toBeTruthy()
    expect(submitPayloads).toHaveLength(2)
    expect(submitPayloads[1]?.idempotencyKey).toBe(
      submitPayloads[0]?.idempotencyKey,
    )
    expect(submitPayloads[1]?.records).toEqual([
      {
        studentId: STUDENT_A_ID,
        status: 'SICK',
        note: 'Istirahat di asrama',
      },
      {
        studentId: STUDENT_B_ID,
        status: 'PRESENT',
        note: null,
      },
    ])
  })

  it('filters out future, expired, and invalid-interval schedules from today attendance entry list', async () => {
    const todayDay = getTodayJakartaDayOfWeek()

    // Direct boundary verification for ASIA_JAKARTA and LEGACY_UTC against 2026-12-08 WIB
    expect(
      isScheduleEffectiveOnJakartaDate(
        {
          active: true,
          validFrom: '2026-12-08T00:00:00',
          validTo: null,
          timeBasis: 'ASIA_JAKARTA',
          invalidInterval: false,
        },
        '2026-12-08',
      ),
    ).toBe(true)
    expect(
      isScheduleEffectiveOnJakartaDate(
        {
          active: true,
          validFrom: '2026-12-09T00:00:00',
          validTo: null,
          timeBasis: 'ASIA_JAKARTA',
          invalidInterval: false,
        },
        '2026-12-08',
      ),
    ).toBe(false)
    expect(
      isScheduleEffectiveOnJakartaDate(
        {
          active: true,
          validFrom: '2026-01-01T00:00:00',
          validTo: '2026-12-07T23:59:59',
          timeBasis: 'ASIA_JAKARTA',
          invalidInterval: false,
        },
        '2026-12-08',
      ),
    ).toBe(false)
    // 2026-12-08T17:00:00Z == 2026-12-09 00:00 WIB -> not yet effective on 2026-12-08 WIB
    expect(
      isScheduleEffectiveOnJakartaDate(
        {
          active: true,
          validFrom: '2026-12-08T17:00:00Z',
          validTo: null,
          timeBasis: 'LEGACY_UTC',
          invalidInterval: false,
        },
        '2026-12-08',
      ),
    ).toBe(false)
    // 2026-12-08T16:59:59Z == 2026-12-08 23:59:59 WIB -> effective on 2026-12-08 WIB
    expect(
      isScheduleEffectiveOnJakartaDate(
        {
          active: true,
          validFrom: '2026-12-08T16:59:59Z',
          validTo: null,
          timeBasis: 'LEGACY_UTC',
          invalidInterval: false,
        },
        '2026-12-08',
      ),
    ).toBe(true)

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse([
            ['teacher.schedule', 'view'],
            ['attendance', 'view'],
            ['attendance', 'create'],
          ])
        }
        if (url.startsWith('/api/v1/schedules')) {
          return jsonResponse(200, {
            data: [
              {
                id: SCHEDULE_1_ID,
                classId: CLASS_1_ID,
                className: 'Kelas 1A',
                dormitoryId: DORM_1_ID,
                dormitoryName: 'Asrama Al-Faruq',
                groupScope: 'PUTRA',
                subjectId: SUBJECT_1_ID,
                subjectName: 'Nahwu Berlaku',
                teacherId: TEACHER_1_ID,
                teacherName: 'Ustadz Ahmad',
                slotId: SLOT_1_ID,
                slotNumber: 1,
                startTime: '07:00',
                endTime: '08:00',
                dayOfWeek: todayDay,
                active: true,
                validFrom: '2026-01-01T00:00:00',
                validTo: null,
                timeBasis: 'ASIA_JAKARTA',
                invalidInterval: false,
                endedAt: null,
                effectiveFrom: '2026-01-01T00:00:00Z',
                sourceScheduleId: null,
              },
              {
                id: SCHEDULE_2_ID,
                classId: CLASS_1_ID,
                className: 'Kelas 1A',
                dormitoryId: DORM_1_ID,
                dormitoryName: 'Asrama Al-Faruq',
                groupScope: 'PUTRA',
                subjectId: SUBJECT_1_ID,
                subjectName: 'Fiqih Masa Depan',
                teacherId: TEACHER_1_ID,
                teacherName: 'Ustadz Ahmad',
                slotId: SLOT_1_ID,
                slotNumber: 2,
                startTime: '08:00',
                endTime: '09:00',
                dayOfWeek: todayDay,
                active: true,
                validFrom: '2099-01-01T00:00:00',
                validTo: null,
                timeBasis: 'ASIA_JAKARTA',
                invalidInterval: false,
                endedAt: null,
                effectiveFrom: '2099-01-01T00:00:00Z',
                sourceScheduleId: null,
              },
              {
                id: SCHEDULE_3_ID,
                classId: CLASS_1_ID,
                className: 'Kelas 1A',
                dormitoryId: DORM_1_ID,
                dormitoryName: 'Asrama Al-Faruq',
                groupScope: 'PUTRA',
                subjectId: SUBJECT_1_ID,
                subjectName: 'Shorof Kedaluwarsa',
                teacherId: TEACHER_1_ID,
                teacherName: 'Ustadz Ahmad',
                slotId: SLOT_1_ID,
                slotNumber: 3,
                startTime: '09:00',
                endTime: '10:00',
                dayOfWeek: todayDay,
                active: true,
                validFrom: '2020-01-01T00:00:00',
                validTo: '2020-12-31T23:59:59',
                timeBasis: 'ASIA_JAKARTA',
                invalidInterval: false,
                endedAt: null,
                effectiveFrom: '2020-01-01T00:00:00Z',
                sourceScheduleId: null,
              },
              {
                id: '00000000-0000-4000-8000-000000003004',
                classId: CLASS_1_ID,
                className: 'Kelas 1A',
                dormitoryId: DORM_1_ID,
                dormitoryName: 'Asrama Al-Faruq',
                groupScope: 'PUTRA',
                subjectId: SUBJECT_1_ID,
                subjectName: 'Tafsir Interval Terbalik',
                teacherId: TEACHER_1_ID,
                teacherName: 'Ustadz Ahmad',
                slotId: SLOT_1_ID,
                slotNumber: 4,
                startTime: '10:00',
                endTime: '11:00',
                dayOfWeek: todayDay,
                active: true,
                validFrom: '2026-06-01T00:00:00Z',
                validTo: '2026-01-01T00:00:00Z',
                timeBasis: 'LEGACY_UTC',
                invalidInterval: true,
                endedAt: null,
                effectiveFrom: '2026-06-01T00:00:00Z',
                sourceScheduleId: null,
              },
            ],
            meta: {
              requestId: 'req-sched-validity',
              pagination: { page: 1, limit: 100, total: 4, totalPages: 1 },
            },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={['/attendance']} />)

    expect(await screen.findByText(/Nahwu Berlaku — Kelas 1A/i)).toBeTruthy()
    expect(screen.queryByText(/Fiqih Masa Depan/i)).toBeNull()
    expect(screen.queryByText(/Shorof Kedaluwarsa/i)).toBeNull()
    expect(screen.queryByText(/Tafsir Interval Terbalik/i)).toBeNull()
    expect(screen.getByText(/1 jadwal berlaku hari ini/i)).toBeTruthy()
  })
})
