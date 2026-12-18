import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import type { AcademicStructure } from '@/features/academic'
import type {
  ClassHomeroomInfo,
  ScheduleConflict,
  ScheduleItem,
  ScheduleReconciliationItem,
  ScheduleSlotItem,
  TeacherItem,
  TeacherSubstitutePair,
} from '@/features/teaching'
import { setCsrfToken } from '@/lib/api-client'

const DORM_1_ID = '00000000-0000-4000-8000-000000000301'
const DORM_2_ID = '00000000-0000-4000-8000-000000000302'
const TRACK_1_ID = '00000000-0000-4000-8000-000000000401'
const CLASS_1_ID = '00000000-0000-4000-8000-000000000501'
const SUBJECT_1_ID = '00000000-0000-4000-8000-000000000601'
const USER_2_ID = '00000000-0000-4000-8000-000000000022'
const TEACHER_1_ID = '00000000-0000-4000-8000-000000001001'
const TEACHER_2_ID = '00000000-0000-4000-8000-000000001002'
const TEACHER_3_ID = '00000000-0000-4000-8000-000000001003'
const SLOT_1_ID = '00000000-0000-4000-8000-000000002001'
const SLOT_1_V2_ID = '00000000-0000-4000-8000-000000002002'
const SLOT_2_ID = '00000000-0000-4000-8000-000000002003'
const SCHEDULE_1_ID = '00000000-0000-4000-8000-000000003001'
const SCHEDULE_2_ID = '00000000-0000-4000-8000-000000003002'
const SCHEDULE_NEW_ID = '00000000-0000-4000-8000-000000003003'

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
        username: 'admin-pengajaran',
        name: 'Admin Pengajaran',
        role: {
          id: '00000000-0000-4000-8000-000000000101',
          name: 'ADMIN_PENGAJARAN',
        },
      },
      csrfToken: 'csrf-v0d-test',
    },
    meta: { requestId: '00000000-0000-4000-8000-000000009992' },
  })
}

function accessMeResponse(options: {
  allDormitories: boolean
  groups: ('PUTRA' | 'PUTRI')[]
  perms: [string, string][]
}) {
  return jsonResponse(200, {
    data: {
      allDormitories: options.allDormitories,
      permissions: options.perms.map(([resource, action], idx) => ({
        id: `00000000-0000-4000-8000-0000000080${String(idx + 1).padStart(2, '0')}`,
        resource,
        action,
      })),
      groupScopes: options.groups,
      dormitories: [
        { id: DORM_1_ID, name: 'Asrama Al-Faruq', groupScope: 'PUTRA' },
        ...(options.groups.includes('PUTRI')
          ? [{ id: DORM_2_ID, name: 'Asrama Khadijah', groupScope: 'PUTRI' }]
          : []),
      ],
    },
    meta: { requestId: '00000000-0000-4000-8000-000000009993' },
  })
}

const FULL_TEACHING_PERMS: [string, string][] = [
  ['user', 'view'],
  ['dormitory', 'view'],
  ['dormitory', 'edit'],
  ['teacher', 'view'],
  ['teacher', 'add'],
  ['teacher', 'edit'],
  ['dormitory.schedule', 'view'],
  ['dormitory.schedule', 'create'],
  ['dormitory.schedule', 'edit'],
  ['dormitory.schedule', 'delete'],
]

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
            teacherName: 'Ustadz Legacy Teks',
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

function sampleTeacher1(): TeacherItem {
  return {
    id: TEACHER_1_ID,
    name: 'Ustadz Ahmad',
    active: true,
    dormitories: [
      { id: DORM_1_ID, name: 'Asrama Al-Faruq', groupScope: 'PUTRA' },
    ],
  }
}

function sampleTeacher2(): TeacherItem {
  return {
    id: TEACHER_2_ID,
    name: 'Ustadz Bilal',
    active: true,
    dormitories: [
      { id: DORM_1_ID, name: 'Asrama Al-Faruq', groupScope: 'PUTRA' },
    ],
  }
}

function sampleSlot1(
  overrides: Partial<ScheduleSlotItem> = {},
): ScheduleSlotItem {
  return {
    id: SLOT_1_ID,
    dormitoryId: DORM_1_ID,
    dormitoryName: 'Asrama Al-Faruq',
    groupScope: 'PUTRA',
    slotNumber: 1,
    startTime: '07:00',
    endTime: '08:00',
    ...overrides,
  }
}

function sampleScheduleLegacy(): ScheduleItem {
  return {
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
    dayOfWeek: 0,
    active: true,
    validFrom: '2025-07-01T00:00:00Z',
    validTo: '2025-06-01T00:00:00Z',
    timeBasis: 'LEGACY_UTC',
    invalidInterval: true,
    endedAt: null,
    effectiveFrom: null,
    sourceScheduleId: null,
  }
}

function sampleConflict(): ScheduleConflict {
  return {
    id: SCHEDULE_2_ID,
    dormitoryId: DORM_1_ID,
    className: 'Kelas 1A',
    teacherName: 'Ustadz Bilal',
    subjectName: 'Shorof Dasar',
    startTime: '07:30',
    endTime: '08:30',
  }
}

describe('App V0d teaching, homeroom, slots, schedules, conflict confirmation, and reconciliation flows', () => {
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

  it('supports teachers list/create, detail rename, status 409, teaching dormitories 409, and substitute empty/assign/409', async () => {
    const user = userEvent.setup()
    let teachers: TeacherItem[] = [sampleTeacher1(), sampleTeacher2()]
    let currentSub: TeacherSubstitutePair | null = null
    let statusCalls = 0
    let subCalls = 0
    let createPayload: Record<string, unknown> | null = null

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA', 'PUTRI'],
            perms: FULL_TEACHING_PERMS,
          })
        }

        if (url.startsWith('/api/v1/users') && method === 'GET') {
          return jsonResponse(200, {
            data: [
              {
                id: USER_2_ID,
                username: 'ustadz.hasan',
                name: 'Ustadz Hasan',
                enabled: true,
                role: {
                  id: '00000000-0000-4000-8000-000000000102',
                  name: 'GURU',
                },
              },
            ],
            meta: {
              requestId: 'req-users',
              pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
            },
          })
        }

        if (url.startsWith('/api/v1/teachers?') && method === 'GET') {
          return jsonResponse(200, {
            data: teachers,
            meta: {
              requestId: 'req-teachers-list',
              pagination: {
                page: 1,
                limit: 25,
                total: teachers.length,
                totalPages: 1,
              },
            },
          })
        }

        if (url === '/api/v1/teachers' && method === 'POST') {
          createPayload = JSON.parse(String(init?.body)) as Record<
            string,
            unknown
          >
          teachers = [
            ...teachers,
            {
              id: TEACHER_3_ID,
              name: String(createPayload.name),
              active: true,
              dormitories: [
                { id: DORM_1_ID, name: 'Asrama Al-Faruq', groupScope: 'PUTRA' },
              ],
            },
          ]
          return jsonResponse(201, {
            data: { id: TEACHER_3_ID },
            meta: { requestId: 'req-create-teacher' },
          })
        }

        if (url === `/api/v1/teachers/${TEACHER_1_ID}` && method === 'GET') {
          const found = teachers.find((t) => t.id === TEACHER_1_ID)!
          return jsonResponse(200, {
            data: found,
            meta: { requestId: 'req-teacher-detail' },
          })
        }

        if (url === `/api/v1/teachers/${TEACHER_1_ID}` && method === 'PATCH') {
          const body = JSON.parse(String(init?.body)) as { name: string }
          teachers = teachers.map((t) =>
            t.id === TEACHER_1_ID ? { ...t, name: body.name } : t,
          )
          return jsonResponse(200, {
            data: { id: TEACHER_1_ID },
            meta: { requestId: 'req-teacher-rename' },
          })
        }

        if (
          url === `/api/v1/teachers/${TEACHER_1_ID}/status` &&
          method === 'PUT'
        ) {
          statusCalls += 1
          return jsonResponse(409, {
            error: {
              code: 'CONFLICT',
              message:
                'Pengajar masih memiliki jadwal aktif atau wali kelas aktif.',
            },
            meta: { requestId: 'req-status-409' },
          })
        }

        if (
          url === `/api/v1/teachers/${TEACHER_1_ID}/dormitories` &&
          method === 'PUT'
        ) {
          return jsonResponse(409, {
            error: {
              code: 'CONFLICT',
              message:
                'Asrama Al-Faruq masih dipakai oleh jadwal aktif pengajar ini.',
            },
            meta: { requestId: 'req-dorms-409' },
          })
        }

        if (
          url === `/api/v1/teachers/${TEACHER_1_ID}/substitute` &&
          method === 'GET'
        ) {
          return jsonResponse(200, {
            data: currentSub,
            meta: { requestId: 'req-sub-get' },
          })
        }

        if (
          url === `/api/v1/teachers/${TEACHER_1_ID}/substitute` &&
          method === 'PUT'
        ) {
          subCalls += 1
          if (subCalls === 1) {
            return jsonResponse(409, {
              error: {
                code: 'CONFLICT',
                message:
                  'Pengajar pengganti sudah menjadi pasangan aktif pengajar lain.',
              },
              meta: { requestId: 'req-sub-409' },
            })
          }
          currentSub = {
            id: '00000000-0000-4000-8000-000000004001',
            primaryTeacherId: TEACHER_1_ID,
            substituteTeacherId: TEACHER_2_ID,
            substituteTeacherName: 'Ustadz Bilal',
            validFrom: '2026-12-04T01:00:00Z',
          }
          return jsonResponse(200, {
            data: { id: currentSub.id },
            meta: { requestId: 'req-sub-ok' },
          })
        }

        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-unexpected' },
        })
      },
    )

    render(<App initialEntries={['/teaching/teachers']} />)

    expect(await screen.findByText('Ustadz Ahmad')).toBeTruthy()

    // Create teacher from existing account
    await user.click(screen.getByRole('button', { name: /Tambah Pengajar/i }))
    await user.click(screen.getByRole('button', { name: /Muat Akun/i }))
    await waitFor(() => {
      expect(screen.getByText(/Pilih akun pengguna…/i)).toBeTruthy()
    })
    await user.click(screen.getByLabelText(/Pilih Akun Pengguna/i))
    await user.click(
      await screen.findByRole('option', { name: /Ustadz Hasan/i }),
    )
    const createDormCheck = screen.getByRole('checkbox', {
      name: /Asrama Al-Faruq/i,
    })
    await user.click(createDormCheck)
    await user.click(screen.getByRole('button', { name: /Simpan Pengajar/i }))

    await waitFor(() => {
      expect(createPayload).toEqual({
        userId: USER_2_ID,
        name: 'Ustadz Hasan',
        dormitoryIds: [DORM_1_ID],
      })
    })
    expect(await screen.findByText('Ustadz Hasan')).toBeTruthy()

    // Navigate to Teacher 1 detail
    const detailLinks = screen.getAllByRole('link', { name: /Detail/i })
    await user.click(detailLinks[0]!)

    expect(
      await screen.findByText(/Detail Pengajar, Asrama & Pengganti/i),
    ).toBeTruthy()
    expect(await screen.findByText('Ustadz Ahmad')).toBeTruthy()
    expect(
      screen.getByText(/Belum ada pengajar pengganti aktif/i),
    ).toBeTruthy()
    expect(
      screen.getAllByText(/tidak mengubah cakupan akses akun/i).length,
    ).toBeGreaterThan(0)

    // Rename teacher
    const nameInput = screen.getByLabelText(/Nama Pengajar/i)
    await user.clear(nameInput)
    await user.type(nameInput, 'Ustadz Ahmad Baru')
    await user.click(screen.getByRole('button', { name: /Simpan Nama/i }))
    expect(await screen.findByText('Ustadz Ahmad Baru')).toBeTruthy()

    // Deactivate -> 409 conflict reason shown
    await user.click(
      screen.getByRole('button', { name: /Nonaktifkan Pengajar/i }),
    )
    await user.click(screen.getByRole('button', { name: /Ya, Nonaktifkan/i }))
    expect(
      await screen.findByText(/Penonaktifan Pengajar Ditolak/i),
    ).toBeTruthy()
    expect(
      screen.getByText(/masih memiliki jadwal aktif atau penugasan wali kelas aktif/i),
    ).toBeTruthy()
    expect(statusCalls).toBe(1)

    // Remove teaching dormitory -> 409 conflict reason shown
    const dormCheckbox = screen.getByRole('checkbox', {
      name: /Asrama Al-Faruq/i,
    })
    await user.click(dormCheckbox)
    await user.click(
      screen.getByRole('button', { name: /Simpan Penugasan Asrama/i }),
    )
    expect(
      await screen.findByText(
        /Asrama tidak dapat dilepas karena masih digunakan oleh jadwal aktif/i,
      ),
    ).toBeTruthy()

    // Assign substitute -> 409 first, then succeeds
    const subTrigger = screen.getByLabelText(/^Tetapkan Pengajar Pengganti$/i)
    await user.click(subTrigger)
    await user.click(
      await screen.findByRole('option', { name: /Ustadz Bilal/i }),
    )
    await user.click(
      screen.getByRole('button', { name: /Tetapkan Pengganti/i }),
    )
    await user.click(
      screen.getByRole('button', { name: /Ya, Tetapkan Pengganti/i }),
    )
    expect(
      await screen.findByText(
        /sudah dipasangkan secara aktif dengan pengajar utama lain/i,
      ),
    ).toBeTruthy()

    await user.click(
      screen.getByRole('button', { name: /Tetapkan Pengganti/i }),
    )
    await user.click(
      screen.getByRole('button', { name: /Ya, Tetapkan Pengganti/i }),
    )
    expect(
      await screen.findByText(/Pengajar Pengganti Ditetapkan/i),
    ).toBeTruthy()
  })

  it('manages class homeroom in DormitoryDetailPage with legacyTeacherName disclaimer, 409 handling, assign, and close', async () => {
    const user = userEvent.setup()
    let homeroom: ClassHomeroomInfo = {
      classId: CLASS_1_ID,
      legacyTeacherName: 'Ustadz Legacy Teks',
      assignment: null,
    }
    let assignCalls = 0

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA', 'PUTRI'],
            perms: FULL_TEACHING_PERMS,
          })
        }
        if (url === `/api/v1/dormitories/${DORM_1_ID}` && method === 'GET') {
          return jsonResponse(200, {
            data: {
              id: DORM_1_ID,
              name: 'Asrama Al-Faruq',
              groupScope: 'PUTRA',
              level: 1,
            },
            meta: { requestId: 'req-dorm-detail' },
          })
        }
        if (url === `/api/v1/dormitories/${DORM_1_ID}/structure`) {
          return jsonResponse(200, {
            data: sampleStructure(),
            meta: { requestId: 'req-struct' },
          })
        }
        if (
          url === `/api/v1/classes/${CLASS_1_ID}/homeroom` &&
          method === 'GET'
        ) {
          return jsonResponse(200, {
            data: homeroom,
            meta: { requestId: 'req-homeroom-get' },
          })
        }
        if (url.startsWith('/api/v1/teachers?') && method === 'GET') {
          return jsonResponse(200, {
            data: [sampleTeacher1(), sampleTeacher2()],
            meta: {
              requestId: 'req-teachers',
              pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
            },
          })
        }
        if (
          url === `/api/v1/classes/${CLASS_1_ID}/homeroom` &&
          method === 'PUT'
        ) {
          assignCalls += 1
          if (assignCalls === 1) {
            return jsonResponse(409, {
              error: {
                code: 'CONFLICT',
                message:
                  'Pengajar sudah menjadi wali kelas aktif pada kelas lain.',
              },
              meta: { requestId: 'req-homeroom-409' },
            })
          }
          const newAssignmentId = '00000000-0000-4000-8000-000000005001'
          homeroom = {
            ...homeroom,
            assignment: {
              id: newAssignmentId,
              teacherId: TEACHER_1_ID,
              teacherName: 'Ustadz Ahmad',
              validFrom: '2026-12-04T02:00:00Z',
            },
          }
          return jsonResponse(200, {
            data: { id: newAssignmentId },
            meta: { requestId: 'req-homeroom-put' },
          })
        }
        if (
          url === `/api/v1/classes/${CLASS_1_ID}/homeroom` &&
          method === 'DELETE'
        ) {
          homeroom = {
            ...homeroom,
            assignment: null,
          }
          return jsonResponse(200, {
            data: { id: '00000000-0000-4000-8000-000000005001' },
            meta: { requestId: 'req-homeroom-del' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-unexpected' },
        })
      },
    )

    render(<App initialEntries={[`/academic/dormitories/${DORM_1_ID}`]} />)

    expect(await screen.findByText('Kelas 1A')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /^Wali Kelas$/i }))

    // Legacy disclaimer visible
    expect(
      await screen.findByText(/Nama Wali Kelas Legacy/i),
    ).toBeTruthy()
    expect(
      screen.getByText(/Nama teks legacy belum tentu terhubung ke akun pengajar/i),
    ).toBeTruthy()

    // Select teacher and hit 409 conflict
    const teacherTrigger = screen.getByLabelText(
      /^Tetapkan Wali Kelas \(Pengajar Aktif di Asrama Ini\)$/i,
    )
    await user.click(teacherTrigger)
    await user.click(
      await screen.findByRole('option', { name: /Ustadz Ahmad/i }),
    )
    await user.click(
      screen.getByRole('button', { name: /Tetapkan Wali Kelas/i }),
    )
    expect(
      await screen.findByText(
        /sudah menjadi wali kelas aktif di kelas lain/i,
      ),
    ).toBeTruthy()

    // Retry assign succeeds
    await user.click(
      screen.getByRole('button', { name: /Tetapkan Wali Kelas/i }),
    )
    expect(await screen.findByText(/Wali Kelas Ditetapkan/i)).toBeTruthy()

    // End homeroom preserves legacyTeacherName
    await user.click(screen.getByRole('button', { name: /Akhiri Penugasan/i }))
    await user.click(
      screen.getByRole('button', { name: /Ya, Akhiri Penugasan/i }),
    )
    expect(
      await screen.findByText(/Penugasan Wali Kelas Diakhiri/i),
    ).toBeTruthy()
    expect(screen.getAllByText(/Ustadz Legacy Teks/i).length).toBeGreaterThan(0)
  })

  it('handles ScheduleSlotsPage conflict confirmation, stale 409 reload without auto-confirm, new slot version ID, and archive 409', async () => {
    const user = userEvent.setup()
    let slots: ScheduleSlotItem[] = [sampleSlot1()]
    let putAttempts = 0
    const confirmedPayloads: unknown[] = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA', 'PUTRI'],
            perms: FULL_TEACHING_PERMS,
          })
        }
        if (url.startsWith('/api/v1/schedule-slots') && method === 'GET') {
          return jsonResponse(200, {
            data: slots,
            meta: {
              requestId: 'req-slots-list',
              pagination: {
                page: 1,
                limit: 25,
                total: slots.length,
                totalPages: 1,
              },
            },
          })
        }
        if (url === `/api/v1/schedule-slots/${SLOT_1_ID}` && method === 'PUT') {
          putAttempts += 1
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>
          if (body.confirmedConflictIds) {
            confirmedPayloads.push(body.confirmedConflictIds)
          }
          // Attempt 1: preview conflicts (200) -> nothing saved yet
          if (putAttempts === 1) {
            return jsonResponse(200, {
              data: { conflicts: [sampleConflict()] },
              meta: { requestId: 'req-slot-conflicts-1' },
            })
          }
          // Attempt 2: stale confirmation -> 409 (must NOT auto-confirm)
          if (putAttempts === 2) {
            return jsonResponse(409, {
              error: {
                code: 'CONFLICT',
                message: 'Daftar bentrok berubah sejak pratinjau terakhir.',
              },
              meta: { requestId: 'req-slot-409' },
            })
          }
          // Attempt 3: second preview conflicts
          if (putAttempts === 3) {
            return jsonResponse(200, {
              data: { conflicts: [sampleConflict()] },
              meta: { requestId: 'req-slot-conflicts-2' },
            })
          }
          // Attempt 4: confirmed -> creates new version ID SLOT_1_V2_ID
          slots = [
            sampleSlot1({
              id: SLOT_1_V2_ID,
              startTime: String(body.startTime),
              endTime: String(body.endTime),
            }),
          ]
          return jsonResponse(200, {
            data: { id: SLOT_1_V2_ID },
            meta: { requestId: 'req-slot-v2-ok' },
          })
        }
        if (
          url === `/api/v1/schedule-slots/${SLOT_1_V2_ID}` &&
          method === 'DELETE'
        ) {
          return jsonResponse(409, {
            error: {
              code: 'CONFLICT',
              message: 'Slot masih digunakan oleh 2 jadwal aktif.',
            },
            meta: { requestId: 'req-slot-archive-409' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-unexpected' },
        })
      },
    )

    render(<App initialEntries={['/teaching/slots']} />)

    expect(await screen.findByText('Slot #1')).toBeTruthy()
    expect(screen.getByText('07:00 – 08:00 WIB')).toBeTruthy()

    // Open edit hours
    await user.click(screen.getByRole('button', { name: /Ubah Jam/i }))
    const endInput = screen.getByLabelText(/Jam Selesai \(WIB\)/i)
    await user.clear(endInput)
    await user.type(endInput, '08:30')

    // Attempt 1 -> 200 conflicts (nothing saved yet)
    await user.click(screen.getByRole('button', { name: /Simpan Jam Slot/i }))
    expect(await screen.findByText(/Perubahan belum tersimpan/i)).toBeTruthy()
    expect(screen.getByText(/Shorof Dasar — Kelas 1A/i)).toBeTruthy()

    // Attempt 2 -> confirm sends confirmedConflictIds -> hits 409 -> MUST NOT auto-confirm
    await user.click(
      screen.getByRole('button', { name: /Konfirmasi & Terapkan Jam Baru/i }),
    )
    expect(
      await screen.findByText(/Perubahan Slot Ditolak — Perlu Tinjau Ulang/i),
    ).toBeTruthy()
    expect(putAttempts).toBe(2)
    expect(confirmedPayloads).toEqual([[SCHEDULE_2_ID]])

    // User manually re-submits -> Attempt 3 (conflicts) -> Attempt 4 (confirmed -> new version ID!)
    await user.click(screen.getByRole('button', { name: /Simpan Jam Slot/i }))
    expect(await screen.findByText(/Perubahan belum tersimpan/i)).toBeTruthy()
    await user.click(
      screen.getByRole('button', { name: /Konfirmasi & Terapkan Jam Baru/i }),
    )
    expect(
      (await screen.findAllByText(new RegExp(SLOT_1_V2_ID))).length,
    ).toBeGreaterThan(0)
    expect(await screen.findByText('07:00 – 08:30 WIB')).toBeTruthy()

    // Archive slot -> 409 conflict displayed clearly
    await user.click(screen.getByRole('button', { name: /Arsipkan/i }))
    await user.click(
      screen.getByRole('button', { name: /Ya, Arsipkan Slot/i }),
    )
    expect(
      await screen.findByText(/Slot masih digunakan oleh 2 jadwal aktif/i),
    ).toBeTruthy()
  })

  it('handles SchedulesPage days 0-6, LEGACY_UTC display toggle, conflict invalidation on form change, confirm, replace, and uncertain 504 timeout', async () => {
    const user = userEvent.setup()
    let schedules: ScheduleItem[] = [sampleScheduleLegacy()]
    let postCalls = 0
    const receivedBodies: Record<string, unknown>[] = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA', 'PUTRI'],
            perms: FULL_TEACHING_PERMS,
          })
        }
        if (url.startsWith('/api/v1/schedules') && method === 'GET') {
          return jsonResponse(200, {
            data: schedules,
            meta: {
              requestId: 'req-sched-list',
              pagination: {
                page: 1,
                limit: 25,
                total: schedules.length,
                totalPages: 1,
              },
            },
          })
        }
        if (url.startsWith('/api/v1/teachers') && method === 'GET') {
          return jsonResponse(200, {
            data: [sampleTeacher1(), sampleTeacher2()],
            meta: {
              requestId: 'req-teachers',
              pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
            },
          })
        }
        if (url === `/api/v1/dormitories/${DORM_1_ID}` && method === 'GET') {
          return jsonResponse(200, {
            data: {
              id: DORM_1_ID,
              name: 'Asrama Al-Faruq',
              groupScope: 'PUTRA',
              level: 1,
            },
            meta: { requestId: 'req-dorm-detail' },
          })
        }
        if (url === `/api/v1/dormitories/${DORM_1_ID}/structure`) {
          return jsonResponse(200, {
            data: sampleStructure(),
            meta: { requestId: 'req-struct' },
          })
        }
        if (url.startsWith('/api/v1/schedule-slots') && method === 'GET') {
          return jsonResponse(200, {
            data: [
              sampleSlot1(),
              sampleSlot1({
                id: SLOT_2_ID,
                slotNumber: 2,
                startTime: '08:00',
                endTime: '09:00',
              }),
            ],
            meta: {
              requestId: 'req-slots',
              pagination: { page: 1, limit: 100, total: 2, totalPages: 1 },
            },
          })
        }
        if (url === '/api/v1/schedules' && method === 'POST') {
          postCalls += 1
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>
          receivedBodies.push(body)
          if (postCalls === 1) {
            return jsonResponse(200, {
              data: { conflicts: [sampleConflict()] },
              meta: { requestId: 'req-sched-conflict-1' },
            })
          }
          if (postCalls === 2) {
            return jsonResponse(200, {
              data: { conflicts: [sampleConflict()] },
              meta: { requestId: 'req-sched-conflict-2' },
            })
          }
          if (postCalls === 3) {
            schedules = [
              {
                ...sampleScheduleLegacy(),
                id: SCHEDULE_NEW_ID,
                dayOfWeek: Number(body.dayOfWeek),
                timeBasis: 'ASIA_JAKARTA',
                validFrom: '2026-12-04T07:00:00',
                validTo: null,
                invalidInterval: false,
                sourceScheduleId: SCHEDULE_1_ID,
              },
            ]
            return jsonResponse(201, {
              data: { id: SCHEDULE_NEW_ID },
              meta: { requestId: 'req-sched-created' },
            })
          }
          return jsonResponse(504, {
            error: {
              code: 'DEPENDENCY_TIMEOUT',
              message: 'Batas waktu server habis.',
            },
            meta: { requestId: 'req-sched-504' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-unexpected' },
        })
      },
    )

    render(<App initialEntries={['/teaching/schedules']} />)

    // Verify day 0 = Ahad, LEGACY_UTC raw Z, invalidInterval, and active=true disclaimer
    expect(await screen.findByText(/Ahad \(0\)/i)).toBeTruthy()
    expect(screen.getByText(/Interval Terbalik/i)).toBeTruthy()
    expect(
      screen.getByText(/Sumber UTC \(Z\): 2025-07-01T00:00:00Z/i),
    ).toBeTruthy()
    expect(screen.getByText(/bukan jaminan/i)).toBeTruthy()

    // Toggle UTC display
    await user.click(screen.getByRole('button', { name: /UTC Asli \(Z\)/i }))
    expect(
      screen.getAllByText(/2025-07-01T00:00:00Z/).length,
    ).toBeGreaterThanOrEqual(2)

    // Click Ganti Jadwal (replacesScheduleId)
    await user.click(screen.getByRole('button', { name: /Ganti Jadwal/i }))
    await waitFor(() => {
      const btn = screen.getByRole('button', {
        name: /Simpan Penggantian Jadwal/i,
      }) as HTMLButtonElement
      expect(btn.disabled).toBe(false)
    })

    // Submit -> 200 conflicts preview
    await user.click(
      screen.getByRole('button', { name: /Simpan Penggantian Jadwal/i }),
    )
    expect(await screen.findByText(/Perubahan belum tersimpan/i)).toBeTruthy()

    // Change day from 0 (Ahad) to 6 (Sabtu) -> MUST invalidate pending conflicts!
    const dayTrigger = screen.getByLabelText(/Hari \(0 = Ahad/i)
    await user.click(dayTrigger)
    await user.click(await screen.findByRole('option', { name: /6 — Sabtu/i }))
    expect(screen.queryByText(/Perubahan belum tersimpan/i)).toBeNull()

    // Re-submit with dayOfWeek = 6 -> conflicts -> explicit confirm -> 201 created!
    await user.click(
      screen.getByRole('button', { name: /Simpan Penggantian Jadwal/i }),
    )
    expect(await screen.findByText(/Perubahan belum tersimpan/i)).toBeTruthy()
    await user.click(
      screen.getByRole('button', { name: /Konfirmasi & Simpan Jadwal/i }),
    )

    expect(await screen.findByText(/Jadwal Berhasil Diganti/i)).toBeTruthy()
    expect(receivedBodies[2]).toMatchObject({
      dayOfWeek: 6,
      replacesScheduleId: SCHEDULE_1_ID,
      confirmedConflictIds: [SCHEDULE_2_ID],
    })
    expect(await screen.findByText(/Sabtu \(6\)/i)).toBeTruthy()

    // Uncertain 504 timeout warns user to check data before retrying
    await user.click(screen.getByRole('button', { name: /Ganti Jadwal/i }))
    await waitFor(() => {
      const btn = screen.getByRole('button', {
        name: /Simpan Penggantian Jadwal/i,
      }) as HTMLButtonElement
      expect(btn.disabled).toBe(false)
    })
    await user.click(
      screen.getByRole('button', { name: /Simpan Penggantian Jadwal/i }),
    )
    expect(
      await screen.findByText(/Status Penyimpanan Jadwal Belum Pasti/i),
    ).toBeTruthy()
  })

  it('guards ScheduleReconciliationPage for partial scope and renders anomalies for full-scope users', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: false,
            groups: ['PUTRA'],
            perms: [
              ['dormitory.schedule', 'view'],
              ['teacher.schedule', 'view'],
            ],
          })
        }
        return jsonResponse(403, {
          error: { code: 'FORBIDDEN', message: 'Akses ditolak.' },
          meta: { requestId: 'req-403' },
        })
      },
    )

    render(<App initialEntries={['/teaching/schedules/reconciliation']} />)
    expect(
      await screen.findByText(/Akses Rekonsiliasi Jadwal Terbatas/i),
    ).toBeTruthy()

    const nav = screen
      .getByText('Akademik')
      .closest('[data-slot="sidebar-group"]')
    expect(nav).not.toBeNull()
    expect(
      screen.queryByRole('link', {
        name: /Rekonsiliasi Jadwal/i,
      }),
    ).toBeNull()
    expect(
      within(nav as HTMLElement).getByRole('link', {
        name: /Jadwal Pelajaran/i,
      }),
    ).toBeTruthy()

    cleanup()
    vi.restoreAllMocks()

    const reconciliationItem: ScheduleReconciliationItem = {
      id: SCHEDULE_1_ID,
      active: true,
      className: 'Kelas 1A',
      dormitoryName: 'Asrama Al-Faruq',
      subjectName: 'Nahwu Dasar',
      teacherName: 'Ustadz Ahmad',
      invalidInterval: true,
      overlappingScheduleIds: [SCHEDULE_2_ID],
      timeBasis: 'LEGACY_UTC',
      validFrom: '2025-07-01T00:00:00Z',
      validTo: '2025-06-01T00:00:00Z',
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA', 'PUTRI'],
            perms: [['dormitory.schedule', 'view']],
          })
        }
        if (url.startsWith('/api/v1/schedules/reconciliation')) {
          return jsonResponse(200, {
            data: [reconciliationItem],
            meta: {
              requestId: 'req-recon-ok',
              pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
            },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={['/teaching/schedules/reconciliation']} />)
    expect(await screen.findByText(/Nahwu Dasar — Kelas 1A/i)).toBeTruthy()
    expect(screen.getAllByText(/Interval Terbalik/i).length).toBeGreaterThan(0)
    expect(screen.getByText(/Bertabrakan dengan 1 jadwal/i)).toBeTruthy()
    expect(screen.getByText(SCHEDULE_2_ID)).toBeTruthy()
    expect(
      screen.getByText(/Sumber UTC \(Z\): 2025-07-01T00:00:00Z/i),
    ).toBeTruthy()
  })

  it('supports selecting teachers beyond 100 items via server search and load-more pagination (314 teachers)', async () => {
    const user = userEvent.setup()
    const TEACHER_314_ID = '00000000-0000-4000-8000-000000001314'
    const teacher314: TeacherItem = {
      id: TEACHER_314_ID,
      name: 'Ustadz Zaki 314',
      active: true,
      dormitories: [
        { id: DORM_1_ID, name: 'Asrama Al-Faruq', groupScope: 'PUTRA' },
      ],
    }
    const requestedTeacherUrls: string[] = []
    let assignedSubId: string | null = null

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA', 'PUTRI'],
            perms: FULL_TEACHING_PERMS,
          })
        }
        if (url === `/api/v1/teachers/${TEACHER_1_ID}` && method === 'GET') {
          return jsonResponse(200, {
            data: sampleTeacher1(),
            meta: { requestId: 'req-t1' },
          })
        }
        if (
          url === `/api/v1/teachers/${TEACHER_1_ID}/substitute` &&
          method === 'GET'
        ) {
          return jsonResponse(200, {
            data: null,
            meta: { requestId: 'req-sub-none' },
          })
        }
        if (
          url === `/api/v1/teachers/${TEACHER_1_ID}/substitute` &&
          method === 'PUT'
        ) {
          const body = JSON.parse(String(init?.body)) as {
            substituteTeacherId: string
          }
          assignedSubId = body.substituteTeacherId
          return jsonResponse(200, {
            data: { id: '00000000-0000-4000-8000-000000004314' },
            meta: { requestId: 'req-sub-set' },
          })
        }
        if (url.startsWith('/api/v1/teachers?') && method === 'GET') {
          requestedTeacherUrls.push(url)
          const parsed = new URL(url, 'http://localhost')
          const search = parsed.searchParams.get('search')
          const page = Number(parsed.searchParams.get('page') ?? '1')
          if (search === 'Zaki') {
            return jsonResponse(200, {
              data: [teacher314],
              meta: {
                requestId: 'req-t-search',
                pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
              },
            })
          }
          if (page === 1) {
            return jsonResponse(200, {
              data: [sampleTeacher1(), sampleTeacher2()],
              meta: {
                requestId: 'req-t-p1',
                pagination: { page: 1, limit: 50, total: 314, totalPages: 7 },
              },
            })
          }
          return jsonResponse(200, {
            data: [teacher314],
            meta: {
              requestId: 'req-t-p2',
              pagination: { page, limit: 50, total: 314, totalPages: 7 },
            },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={[`/teaching/teachers/${TEACHER_1_ID}`]} />)

    expect(
      await screen.findByText(/Menampilkan 2 dari 314 pengajar/i),
    ).toBeTruthy()
    expect(
      screen.getByRole('button', { name: /Muat lebih banyak \(1\/7\)/i }),
    ).toBeTruthy()

    // Load page 2 directly via pagination button
    await user.click(
      screen.getByRole('button', { name: /Muat lebih banyak \(1\/7\)/i }),
    )
    expect(
      await screen.findByText(/Menampilkan 3 dari 314 pengajar/i),
    ).toBeTruthy()
    expect(requestedTeacherUrls.some((u) => u.includes('page=2'))).toBe(true)

    // Search via server for teacher #314 and assign as substitute
    const searchInput = screen.getByLabelText(
      /Cari Tetapkan Pengajar Pengganti/i,
    )
    await user.type(searchInput, 'Zaki')
    await user.click(screen.getByRole('button', { name: /^Cari$/i }))
    expect(
      await screen.findByText(/Menampilkan 1 dari 1 pengajar/i),
    ).toBeTruthy()

    await user.click(screen.getByLabelText(/^Tetapkan Pengajar Pengganti$/i))
    await user.click(
      await screen.findByRole('option', { name: /Ustadz Zaki 314/i }),
    )
    await user.click(
      screen.getByRole('button', { name: /Tetapkan Pengganti/i }),
    )
    await user.click(
      screen.getByRole('button', { name: /Ya, Tetapkan Pengganti/i }),
    )

    await waitFor(() => {
      expect(assignedSubId).toBe(TEACHER_314_ID)
    })
  })

  it('loads schedule slots beyond 10 pages without an artificial cap using dormitory search', async () => {
    const user = userEvent.setup()
    const SLOT_PAGE_12_ID = '00000000-0000-4000-8000-000000002012'
    const requestedSlotPages: number[] = []
    let usedDormitorySearch = false

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA', 'PUTRI'],
            perms: FULL_TEACHING_PERMS,
          })
        }
        if (url.startsWith('/api/v1/schedules') && method === 'GET') {
          return jsonResponse(200, {
            data: [],
            meta: {
              requestId: 'req-sched',
              pagination: { page: 1, limit: 25, total: 0, totalPages: 0 },
            },
          })
        }
        if (url.startsWith('/api/v1/teachers') && method === 'GET') {
          return jsonResponse(200, {
            data: [sampleTeacher1()],
            meta: {
              requestId: 'req-teachers',
              pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
            },
          })
        }
        if (url === `/api/v1/dormitories/${DORM_1_ID}/structure`) {
          return jsonResponse(200, {
            data: sampleStructure(),
            meta: { requestId: 'req-struct' },
          })
        }
        if (url.startsWith('/api/v1/schedule-slots') && method === 'GET') {
          const parsed = new URL(url, 'http://localhost')
          const page = Number(parsed.searchParams.get('page') ?? '1')
          const search = parsed.searchParams.get('search')
          requestedSlotPages.push(page)
          if (search === 'Asrama Al-Faruq') {
            usedDormitorySearch = true
          }
          const pageItems: ScheduleSlotItem[] =
            page === 12
              ? [
                  sampleSlot1({
                    id: SLOT_PAGE_12_ID,
                    slotNumber: 12,
                    startTime: '19:00',
                    endTime: '20:00',
                  }),
                ]
              : [
                  sampleSlot1({
                    id: `00000000-0000-4000-8000-0000000021${String(page).padStart(2, '0')}`,
                    dormitoryId: DORM_2_ID,
                    dormitoryName: 'Asrama Al-Faruq Putri',
                    groupScope: 'PUTRI',
                    slotNumber: page,
                  }),
                ]
          return jsonResponse(200, {
            data: pageItems,
            meta: {
              requestId: `req-slots-p${page}`,
              pagination: { page, limit: 100, total: 1200, totalPages: 12 },
            },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={['/teaching/schedules']} />)

    expect(
      await screen.findByRole('button', { name: /Tambah Jadwal/i }),
    ).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /Tambah Jadwal/i }))

    await user.click(screen.getAllByLabelText(/^Asrama$/i)[0]!)
    await user.click(
      await screen.findByRole('option', { name: /Asrama Al-Faruq \(PUTRA\)/i }),
    )

    await waitFor(() => {
      expect(requestedSlotPages).toContain(12)
    })
    expect(usedDormitorySearch).toBe(true)

    await user.click(screen.getByLabelText(/Slot Waktu \(WIB\)/i))
    expect(
      await screen.findByRole('option', {
        name: /Slot #12 \(19:00 – 20:00 WIB\)/i,
      }),
    ).toBeTruthy()
  })

  it('handles schedule and homeroom forms clearly when mutation permissions lack required read permissions', async () => {
    const user = userEvent.setup()
    const calledUrls: string[] = []

    // Scenario A: actor has dormitory.schedule:view + create + edit WITHOUT dormitory:view and WITHOUT teacher:view
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString()
        calledUrls.push(url)
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA', 'PUTRI'],
            perms: [
              ['dormitory.schedule', 'view'],
              ['dormitory.schedule', 'create'],
              ['dormitory.schedule', 'edit'],
            ],
          })
        }
        if (url.startsWith('/api/v1/schedules')) {
          return jsonResponse(200, {
            data: [sampleScheduleLegacy()],
            meta: {
              requestId: 'req-sched',
              pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
            },
          })
        }
        if (url.startsWith('/api/v1/schedule-slots')) {
          return jsonResponse(200, {
            data: [sampleSlot1()],
            meta: {
              requestId: 'req-slots',
              pagination: { page: 1, limit: 100, total: 1, totalPages: 1 },
            },
          })
        }
        return jsonResponse(403, {
          error: { code: 'FORBIDDEN', message: 'Forbidden' },
          meta: { requestId: 'req-403' },
        })
      },
    )

    render(<App initialEntries={['/teaching/schedules']} />)

    expect(
      await screen.findByText(
        /Izin Baca Pendukung Formulir Jadwal Belum Lengkap/i,
      ),
    ).toBeTruthy()
    expect(screen.getByText('dormitory:view')).toBeTruthy()
    expect(
      screen.getByText('teacher:view atau dormitory.teacher:view'),
    ).toBeTruthy()

    // Open form and pick dormitory -> must NOT call /structure or /teachers, submit stays disabled
    await user.click(screen.getByRole('button', { name: /Tambah Jadwal/i }))
    await user.click(screen.getAllByLabelText(/^Asrama$/i)[0]!)
    await user.click(
      await screen.findByRole('option', { name: /Asrama Al-Faruq \(PUTRA\)/i }),
    )
    const submitBtn = screen.getByRole('button', {
      name: /^Simpan Jadwal$/i,
    }) as HTMLButtonElement
    expect(submitBtn.disabled).toBe(true)
    expect(calledUrls.some((u) => u.includes('/structure'))).toBe(false)
    expect(calledUrls.some((u) => u.includes('/api/v1/teachers'))).toBe(false)

    cleanup()
    vi.restoreAllMocks()

    // Scenario B: actor has teacher.schedule:view + dormitory.schedule:create + dormitory:view + teacher:view WITHOUT dormitory.schedule:view
    const calledUrlsB: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString()
        calledUrlsB.push(url)
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA', 'PUTRI'],
            perms: [
              ['teacher.schedule', 'view'],
              ['dormitory.schedule', 'create'],
              ['dormitory', 'view'],
              ['teacher', 'view'],
            ],
          })
        }
        if (url.startsWith('/api/v1/schedules')) {
          return jsonResponse(200, {
            data: [],
            meta: {
              requestId: 'req-sched-b',
              pagination: { page: 1, limit: 25, total: 0, totalPages: 0 },
            },
          })
        }
        if (url.startsWith('/api/v1/teachers')) {
          return jsonResponse(200, {
            data: [sampleTeacher1()],
            meta: {
              requestId: 'req-teachers-b',
              pagination: { page: 1, limit: 50, total: 1, totalPages: 1 },
            },
          })
        }
        if (url === `/api/v1/dormitories/${DORM_1_ID}/structure`) {
          return jsonResponse(200, {
            data: sampleStructure(),
            meta: { requestId: 'req-struct-b' },
          })
        }
        return jsonResponse(403, {
          error: { code: 'FORBIDDEN', message: 'Forbidden' },
          meta: { requestId: 'req-403-b' },
        })
      },
    )

    render(<App initialEntries={['/teaching/schedules']} />)
    expect(
      await screen.findByText(
        /Izin Baca Pendukung Formulir Jadwal Belum Lengkap/i,
      ),
    ).toBeTruthy()
    expect(screen.getByText('dormitory.schedule:view')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /Tambah Jadwal/i }))
    await user.click(screen.getAllByLabelText(/^Asrama$/i)[0]!)
    await user.click(
      await screen.findByRole('option', { name: /Asrama Al-Faruq \(PUTRA\)/i }),
    )
    expect(calledUrlsB.some((u) => u.includes('/api/v1/schedule-slots'))).toBe(
      false,
    )

    cleanup()
    vi.restoreAllMocks()

    // Scenario C: Homeroom editor with dormitory:view + dormitory:edit WITHOUT teacher:view
    const calledUrlsC: string[] = []
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()
        calledUrlsC.push(`${method} ${url}`)
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA', 'PUTRI'],
            perms: [
              ['dormitory', 'view'],
              ['dormitory', 'edit'],
            ],
          })
        }
        if (url === `/api/v1/dormitories/${DORM_1_ID}`) {
          return jsonResponse(200, {
            data: {
              id: DORM_1_ID,
              name: 'Asrama Al-Faruq',
              groupScope: 'PUTRA',
              level: 1,
            },
            meta: { requestId: 'req-d' },
          })
        }
        if (url === `/api/v1/dormitories/${DORM_1_ID}/structure`) {
          return jsonResponse(200, {
            data: sampleStructure(),
            meta: { requestId: 'req-s' },
          })
        }
        if (
          url === `/api/v1/classes/${CLASS_1_ID}/homeroom` &&
          method === 'GET'
        ) {
          return jsonResponse(200, {
            data: {
              classId: CLASS_1_ID,
              legacyTeacherName: 'Ustadz Legacy Teks',
              assignment: {
                id: '00000000-0000-4000-8000-000000005001',
                teacherId: TEACHER_1_ID,
                teacherName: 'Ustadz Ahmad',
                validFrom: '2026-12-04T02:00:00Z',
              },
            },
            meta: { requestId: 'req-h' },
          })
        }
        return jsonResponse(403, {
          error: { code: 'FORBIDDEN', message: 'Forbidden' },
          meta: { requestId: 'req-403-c' },
        })
      },
    )

    render(<App initialEntries={[`/academic/dormitories/${DORM_1_ID}`]} />)
    expect(await screen.findByText('Kelas 1A')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /^Wali Kelas$/i }))
    expect(
      await screen.findByText(
        /Izin Membaca Daftar Pengajar Diperlukan untuk Memilih Wali Kelas/i,
      ),
    ).toBeTruthy()
    expect(calledUrlsC.some((u) => u.includes('/api/v1/teachers'))).toBe(false)
    // Akhiri Penugasan remains available since DELETE only requires dormitory:edit
    expect(
      screen.getByRole('button', { name: /Akhiri Penugasan/i }),
    ).toBeTruthy()
  })
})
