import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import type { AcademicStructure, DormitoryListItem } from '@/features/academic'
import { setCsrfToken } from '@/lib/api-client'

const DORM_1_ID = '00000000-0000-4000-8000-000000000301'
const DORM_2_ID = '00000000-0000-4000-8000-000000000302'
const TRACK_1_ID = '00000000-0000-4000-8000-000000000401'
const CLASS_1_ID = '00000000-0000-4000-8000-000000000501'
const CLASS_2_ID = '00000000-0000-4000-8000-000000000502'
const SUBJECT_1_ID = '00000000-0000-4000-8000-000000000601'
const SKS_LEGACY_ID = '00000000-0000-4000-8000-000000000701'
const SKS_ARCHIVED_ID = '00000000-0000-4000-8000-000000000702'
const STUDENT_1_ID = '00000000-0000-4000-8000-000000000901'
const STUDENT_2_ID = '00000000-0000-4000-8000-000000000902'

function jsonResponse(
  status: number,
  body: unknown,
  requestId = '00000000-0000-4000-8000-000000000990',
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
    meta: { requestId: '00000000-0000-4000-8000-000000000991' },
  })
}

function authMeResponse() {
  return jsonResponse(200, {
    data: {
      user: {
        id: '00000000-0000-4000-8000-000000000001',
        username: 'admin-akademik',
        name: 'Admin Akademik',
        role: {
          id: '00000000-0000-4000-8000-000000000101',
          name: 'ADMIN_AKADEMIK',
        },
      },
      csrfToken: 'csrf-v0c-test',
    },
    meta: { requestId: '00000000-0000-4000-8000-000000000992' },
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
        id: `00000000-0000-4000-8000-00000000080${idx + 1}`,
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
    meta: { requestId: '00000000-0000-4000-8000-000000000993' },
  })
}

function sampleStructure(dormName = 'Asrama Al-Faruq'): AcademicStructure {
  return {
    id: DORM_1_ID,
    name: dormName,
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
          {
            id: CLASS_2_ID,
            name: 'Kelas 1 Lama',
            active: false,
            teacherName: null,
            homeroomTeacherId: null,
            homeroomTeacherName: null,
          },
        ],
        subjects: [{ id: SUBJECT_1_ID, name: 'Nahwu Dasar' }],
        sks: [
          {
            id: SKS_LEGACY_ID,
            name: 'SKS Jurumiyah Legacy',
            sksKey: 'sks-jurumiyah-1',
            passingGrade: 75,
            validFrom: '2025-07-01T00:00:00.000000',
            validTo: '2025-06-01T00:00:00.000000',
            deletedAt: null,
            deletedTimeBasis: null,
            timeBasis: 'LEGACY_UNKNOWN',
            invalidInterval: true,
          },
          {
            id: SKS_ARCHIVED_ID,
            name: 'SKS Arsip 2024',
            sksKey: 'sks-arsip-2024',
            passingGrade: 70,
            validFrom: '2024-01-01T00:00:00',
            validTo: '2024-12-31T00:00:00',
            deletedAt: '2025-01-05T10:15:00.000000',
            deletedTimeBasis: 'LEGACY_UNKNOWN',
            timeBasis: 'ASIA_JAKARTA',
            invalidInterval: false,
          },
        ],
      },
    ],
  }
}

describe('App V0c academic structure, SKS reconciliation, atomic enrollments, and V0b active-class alignment', () => {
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

  it('manages dormitories, tracks, classes (409 inactive conflict), shared subjects (403 partial scope), and SKS legacy/409 reconciliation hold', async () => {
    let dorms: DormitoryListItem[] = [
      {
        id: DORM_1_ID,
        name: 'Asrama Al-Faruq',
        groupScope: 'PUTRA',
        level: 1,
        trackCount: 1,
        activeClassCount: 1,
        activeStudentCount: 18,
      },
      {
        id: '00000000-0000-4000-8000-000000000309',
        name: 'Asrama Khadijah',
        groupScope: 'PUTRI',
        level: 2,
        trackCount: 2,
        activeClassCount: 2,
        activeStudentCount: 24,
      },
    ]
    let currentStructure = sampleStructure()

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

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
        if (url.includes('/api/v1/dormitories?') && method === 'GET') {
          const parsedUrl = new URL(url, 'http://127.0.0.1')
          const groupFilter = parsedUrl.searchParams.get('groupScope')
          const filtered = groupFilter
            ? dorms.filter((d) => d.groupScope === groupFilter)
            : dorms
          return jsonResponse(200, {
            data: filtered,
            meta: {
              requestId: '00000000-0000-4000-8000-000000000910',
              pagination: {
                page: 1,
                limit: 25,
                total: filtered.length,
                totalPages: 1,
              },
            },
          })
        }
        if (url.endsWith('/api/v1/dormitories') && method === 'POST') {
          const body = JSON.parse(String(init?.body)) as {
            name: string
            groupScope: 'PUTRA' | 'PUTRI'
            level: number
          }
          const isDuplicate = dorms.some(
            (d) =>
              d.groupScope === body.groupScope &&
              d.name.trim().toLowerCase() === body.name.trim().toLowerCase(),
          )
          if (isDuplicate) {
            return jsonResponse(409, {
              error: {
                code: 'CONFLICT',
                message: 'Nama asrama sudah terdaftar pada kelompok tersebut.',
                details: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000919' },
            })
          }
          dorms = [
            ...dorms,
            {
              id: DORM_2_ID,
              name: body.name,
              groupScope: body.groupScope,
              level: body.level,
              trackCount: 0,
              activeClassCount: 0,
              activeStudentCount: 0,
            },
          ]
          return jsonResponse(201, {
            data: { id: DORM_2_ID },
            meta: { requestId: '00000000-0000-4000-8000-000000000911' },
          })
        }
        if (url.endsWith(`/api/v1/dormitories/${DORM_1_ID}`) && method === 'GET') {
          return jsonResponse(200, {
            data: {
              id: currentStructure.id,
              name: currentStructure.name,
              groupScope: currentStructure.groupScope,
              level: currentStructure.level,
            },
            meta: { requestId: '00000000-0000-4000-8000-000000000912' },
          })
        }
        if (
          url.endsWith(`/api/v1/dormitories/${DORM_1_ID}`) &&
          method === 'PATCH'
        ) {
          const body = JSON.parse(String(init?.body)) as {
            name: string
            level: number
          }
          currentStructure = {
            ...currentStructure,
            name: body.name,
            level: body.level,
          }
          return jsonResponse(200, {
            data: { updated: true },
            meta: { requestId: '00000000-0000-4000-8000-000000000913' },
          })
        }
        if (
          url.endsWith(`/api/v1/dormitories/${DORM_1_ID}`) &&
          method === 'GET'
        ) {
          return jsonResponse(200, {
            data: {
              id: currentStructure.id,
              name: currentStructure.name,
              groupScope: currentStructure.groupScope,
              level: currentStructure.level,
            },
            meta: { requestId: '00000000-0000-4000-8000-000000000970' },
          })
        }
        if (url.endsWith(`/api/v1/dormitories/${DORM_1_ID}/structure`)) {
          return jsonResponse(200, {
            data: currentStructure,
            meta: { requestId: '00000000-0000-4000-8000-000000000914' },
          })
        }
        if (url.endsWith(`/api/v1/dormitories/${DORM_1_ID}/available-tracks`)) {
          return jsonResponse(200, {
            data: [
              {
                id: '00000000-0000-4000-8000-000000000402',
                name: 'Fan Alfiyah',
                targetDays: 365,
                level: 2,
                attachedDormitoryNames: ['Asrama Khadijah'],
              },
            ],
            meta: { requestId: '00000000-0000-4000-8000-000000000920' },
          })
        }
        if (
          url.endsWith(
            `/api/v1/dormitories/${DORM_1_ID}/tracks/00000000-0000-4000-8000-000000000402`,
          ) &&
          method === 'POST'
        ) {
          currentStructure = {
            ...currentStructure,
            tracks: [
              ...currentStructure.tracks,
              {
                id: '00000000-0000-4000-8000-000000000402',
                name: 'Fan Alfiyah',
                targetDays: 365,
                level: 2,
                dormitoryLevel: 2,
                classes: [],
                subjects: [],
                sks: [],
              },
            ],
          }
          return jsonResponse(200, {
            data: { updated: true },
            meta: { requestId: '00000000-0000-4000-8000-000000000921' },
          })
        }
        if (
          url.endsWith(`/api/v1/dormitories/${DORM_1_ID}/tracks/${TRACK_1_ID}`) &&
          method === 'DELETE'
        ) {
          return jsonResponse(409, {
            error: {
              code: 'CONFLICT',
              message: 'Fan masih memiliki kelas pada asrama ini.',
              details: [],
            },
            meta: { requestId: '00000000-0000-4000-8000-000000000915' },
          })
        }
        if (url.endsWith(`/api/v1/classes/${CLASS_1_ID}`) && method === 'PATCH') {
          return jsonResponse(409, {
            error: {
              code: 'CONFLICT',
              message: 'Kelas masih memiliki santri aktif.',
              details: [],
            },
            meta: { requestId: '00000000-0000-4000-8000-000000000916' },
          })
        }
        if (
          url.endsWith(`/api/v1/subjects/${SUBJECT_1_ID}`) &&
          method === 'PATCH'
        ) {
          return jsonResponse(403, {
            error: {
              code: 'FORBIDDEN',
              message: 'Akses ditolak.',
              details: [],
            },
            meta: { requestId: '00000000-0000-4000-8000-000000000917' },
          })
        }
        if (
          url.endsWith(`/api/v1/sks/${SKS_LEGACY_ID}/versions`) &&
          method === 'POST'
        ) {
          return jsonResponse(409, {
            error: {
              code: 'CONFLICT',
              message: 'SKS memerlukan rekonsiliasi.',
              details: [],
            },
            meta: { requestId: '00000000-0000-4000-8000-000000000918' },
          })
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`)
      },
    )

    const user = userEvent.setup()
    render(<App initialEntries={['/']} />)

    // 1. Navigate via Sidebar to "Asrama, Fan & Kelas"
    const navLink = await screen.findByRole('link', {
      name: /asrama, fan & kelas/i,
    })
    await user.click(navLink)

    await waitFor(() => {
      expect(screen.getAllByText('Asrama Al-Faruq').length).toBeGreaterThanOrEqual(
        1,
      )
    })

    // Filter by groupScope
    await user.click(screen.getByLabelText(/^kelompok$/i))
    await user.click(await screen.findByRole('option', { name: 'Putri' }))
    await waitFor(() => {
      expect(screen.queryByText('Asrama Al-Faruq')).toBeNull()
      expect(
        screen.getAllByText('Asrama Khadijah').length,
      ).toBeGreaterThanOrEqual(1)
    })
    await user.click(screen.getByRole('button', { name: /^reset$/i }))
    await waitFor(() => {
      expect(
        screen.getAllByText('Asrama Al-Faruq').length,
      ).toBeGreaterThanOrEqual(1)
    })

    // 2. Create new dormitory in dialog (validates level >= 1, surfaces 409 conflict, then succeeds)
    await user.click(screen.getByRole('button', { name: /tambah asrama/i }))
    const dialog = await screen.findByRole('dialog')
    const nameInput = within(dialog).getByLabelText(/^nama asrama$/i)
    const levelInput = within(dialog).getByLabelText(/level jenjang/i)
    await user.type(nameInput, 'Asrama Al-Faruq')
    await user.clear(levelInput)
    await user.type(levelInput, '0')
    await user.click(within(dialog).getByRole('button', { name: /simpan asrama/i }))
    expect(
      await within(dialog).findByText(
        /level asrama harus bilangan bulat minimal 1/i,
      ),
    ).toBeTruthy()

    await user.clear(levelInput)
    await user.type(levelInput, '1')
    await user.click(within(dialog).getByRole('button', { name: /simpan asrama/i }))
    expect(
      await within(dialog).findByText(
        /nama asrama sudah terdaftar pada kelompok tersebut/i,
      ),
    ).toBeTruthy()

    await user.clear(nameInput)
    await user.type(nameInput, 'Asrama Al-Ikhlas')
    await user.click(within(dialog).getByRole('button', { name: /simpan asrama/i }))

    await waitFor(() => {
      expect(
        screen.getAllByText('Asrama Al-Ikhlas').length,
      ).toBeGreaterThanOrEqual(1)
      expect(
        screen.getByRole('link', { name: /buka struktur asrama ini/i }),
      ).toBeTruthy()
    })

    // 3. Open Dormitory Structure detail
    const manageLinks = screen.getAllByRole('link', {
      name: /kelola struktur/i,
    })
    await user.click(manageLinks[0])

    await waitFor(() => {
      expect(screen.getByText('Data Bersama Lintas Asrama')).toBeTruthy()
    })

    // 3b. Attach existing track by name lookup (no raw UUID input)
    await user.click(screen.getByRole('button', { name: /hubungkan fan/i }))
    const attachDialog = await screen.findByRole('dialog')
    await waitFor(() => {
      const btn = within(attachDialog).getByRole('button', {
        name: /hubungkan fan/i,
      }) as HTMLButtonElement
      expect(btn.disabled).toBe(false)
    })
    await user.click(
      within(attachDialog).getByRole('button', { name: /hubungkan fan/i }),
    )
    await waitFor(() => {
      expect(screen.getAllByText('Fan Alfiyah').length).toBeGreaterThanOrEqual(1)
    })
    await user.click(screen.getByRole('button', { name: /fan jurumiyah/i }))

    // 4. Detach track -> 409 conflict explained (including inactive classes)
    await user.click(screen.getByRole('button', { name: /^lepas$/i }))
    await user.click(screen.getByRole('button', { name: /ya, lepas fan/i }))
    await waitFor(() => {
      expect(screen.getByText(/pelepasan hubungan fan ditolak/i)).toBeTruthy()
    })
    expect(screen.getByText(/termasuk kelas nonaktif/i)).toBeTruthy()

    // 5. Disable active class -> 409 conflict explained inside edit class dialog
    const editClassButtons = screen.getAllByRole('button', {
      name: /ubah kelas/i,
    })
    await user.click(editClassButtons[0])
    const editClassDialog = await screen.findByRole('dialog')
    await user.click(within(editClassDialog).getByLabelText(/status kelas/i))
    await user.click(await screen.findByRole('option', { name: 'Nonaktif' }))
    await user.click(
      within(editClassDialog).getByRole('button', { name: /simpan perubahan/i }),
    )
    await waitFor(() => {
      expect(
        within(editClassDialog).getByText(/penonaktifan kelas ditolak/i),
      ).toBeTruthy()
    })
    await user.click(within(editClassDialog).getByRole('button', { name: /batal/i }))

    // 6. Subjects tab -> verify no move-subject action & shared data 403 message inside edit dialog
    await user.click(screen.getByRole('tab', { name: /mata pelajaran/i }))
    expect(
      screen.getByText(/pemindahan mata pelajaran antar-fan belum tersedia/i),
    ).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /ubah nama/i }))
    const editSubjectDialog = await screen.findByRole('dialog')
    await user.click(
      within(editSubjectDialog).getByRole('button', { name: /^simpan$/i }),
    )
    await waitFor(() => {
      expect(
        within(editSubjectDialog).getByText(
          /memerlukan hak akses atas seluruh asrama/i,
        ),
      ).toBeTruthy()
    })
    await user.click(
      within(editSubjectDialog).getByRole('button', { name: /batal/i }),
    )

    // 7. SKS tab -> LEGACY_UNKNOWN preserved raw, deletedTimeBasis shown, 409 reconciliation hold
    await user.click(screen.getByRole('tab', { name: /sks & versi/i }))
    expect(screen.getByText('2025-07-01')).toBeTruthy()
    expect(screen.getByText('Interval Bermasalah')).toBeTruthy()
    expect(screen.getByText('Arsip: Zona Tidak Diketahui')).toBeTruthy()
    expect(screen.getByText('2025-01-05 10:15:00')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /versi baru/i }))
    const versionDialog = await screen.findByRole('dialog')
    await user.click(
      within(versionDialog).getByRole('button', { name: /simpan versi baru/i }),
    )
    await waitFor(() => {
      expect(
        within(versionDialog).getByText(/sks memerlukan rekonsiliasi/i),
      ).toBeTruthy()
    })
    expect(
      within(versionDialog).getByText(
        /koreksi otomatis untuk sks yang ditahan/i,
      ),
    ).toBeTruthy()
  })

  it('restricts SKS reconciliation to full-scope dormitory:view users and displays legacy issues when allowed', async () => {
    // 1. Partial scope user (not allDormitories) -> menu hidden & direct route shows FORBIDDEN
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: false,
            groups: ['PUTRA'],
            perms: [['dormitory', 'view']],
          })
        }
        throw new Error(`Unexpected fetch for partial user: ${url}`)
      },
    )

    const partialView = render(
      <App initialEntries={['/academic/sks-reconciliation']} />,
    )
    await waitFor(() => {
      expect(screen.getByText('Akses Rekonsiliasi SKS Ditolak')).toBeTruthy()
    })
    expect(screen.queryByRole('link', { name: /rekonsiliasi sks/i })).toBeNull()
    partialView.unmount()

    // 2. Full-scope user (dormitory:view + allDormitories + PUTRA & PUTRI) -> loads list
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA', 'PUTRI'],
            perms: [['dormitory', 'view']],
          })
        }
        if (url.includes('/api/v1/sks/reconciliation')) {
          return jsonResponse(200, {
            data: [
              {
                id: SKS_LEGACY_ID,
                trackId: null,
                name: 'SKS Terbalik Arsip',
                sksKey: null,
                validFrom: '2025-12-01T00:00:00.000000',
                validTo: '2025-01-01T00:00:00.000000',
                timeBasis: 'LEGACY_UNKNOWN',
                invalidInterval: true,
                missingTrack: true,
                missingKey: true,
              },
            ],
            meta: {
              requestId: '00000000-0000-4000-8000-000000000930',
              pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
            },
          })
        }
        throw new Error(`Unexpected fetch for full user: ${url}`)
      },
    )

    render(<App initialEntries={['/academic/sks-reconciliation']} />)
    await waitFor(() => {
      expect(screen.getByText('SKS Terbalik Arsip')).toBeTruthy()
    })
    expect(screen.getByText('Interval Terbalik')).toBeTruthy()
    expect(screen.getByText('Tanpa Fan')).toBeTruthy()
    expect(screen.getByText('Tanpa Kunci SKS')).toBeTruthy()
    expect(screen.getByText('2025-12-01')).toBeTruthy()
    expect(screen.getByText('Waktu Sumber (Zona Tidak Diketahui)')).toBeTruthy()
  })

  it('handles atomic batch enrollments (409 full rollback notice, 200 transfer, move-dormitory) and V0b empty active classes state', async () => {
    let transferCalls = 0
    let lastMoveBody: unknown = null

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA', 'PUTRI'],
            perms: [
              ['student', 'view'],
              ['student', 'edit'],
            ],
          })
        }
        if (url.includes('/api/v1/students?')) {
          return jsonResponse(200, {
            data: [
              {
                id: STUDENT_1_ID,
                nis: '20260001',
                externalMemberId: 'ANG-001',
                name: 'Santri Satu',
                groupScope: 'PUTRA',
                status: 'ACTIVE',
                dormitory: { id: DORM_1_ID, name: 'Asrama Al-Faruq' },
                class: {
                  id: CLASS_1_ID,
                  name: 'Kelas 1A',
                  track: { id: TRACK_1_ID, name: 'Fan Jurumiyah' },
                },
              },
              {
                id: STUDENT_2_ID,
                nis: '20260002',
                externalMemberId: 'ANG-002',
                name: 'Santri Dua',
                groupScope: 'PUTRA',
                status: 'ACTIVE',
                dormitory: { id: DORM_1_ID, name: 'Asrama Al-Faruq' },
                class: {
                  id: CLASS_1_ID,
                  name: 'Kelas 1A',
                  track: { id: TRACK_1_ID, name: 'Fan Jurumiyah' },
                },
              },
            ],
            meta: {
              requestId: '00000000-0000-4000-8000-000000000940',
              pagination: { page: 1, limit: 25, total: 2, totalPages: 1 },
            },
          })
        }
        if (url.endsWith('/api/v1/student-placement-options')) {
          return jsonResponse(200, {
            data: {
              dormitories: [
                { id: DORM_1_ID, name: 'Asrama Al-Faruq', groupScope: 'PUTRA' },
                { id: DORM_2_ID, name: 'Asrama Khadijah', groupScope: 'PUTRI' },
              ],
              classes: [
                {
                  id: CLASS_1_ID,
                  name: 'Kelas 1A',
                  dormitoryId: DORM_1_ID,
                  trackId: TRACK_1_ID,
                  trackName: 'Fan Jurumiyah',
                },
              ],
            },
            meta: { requestId: '00000000-0000-4000-8000-000000000941' },
          })
        }
        if (url.endsWith('/api/v1/enrollments/transfer') && method === 'POST') {
          transferCalls += 1
          if (transferCalls === 1) {
            return jsonResponse(409, {
              error: {
                code: 'CONFLICT',
                message: 'Satu santri bertabrakan dengan riwayat.',
                details: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000942' },
            })
          }
          return jsonResponse(200, {
            data: { updated: true },
            meta: { requestId: '00000000-0000-4000-8000-000000000943' },
          })
        }
        if (
          url.endsWith('/api/v1/enrollments/move-dormitory') &&
          method === 'POST'
        ) {
          lastMoveBody = init?.body ? JSON.parse(String(init.body)) : null
          return jsonResponse(200, {
            data: { updated: true },
            meta: { requestId: '00000000-0000-4000-8000-000000000944' },
          })
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`)
      },
    )

    const user = userEvent.setup()
    const enrollView = render(<App initialEntries={['/academic/enrollments']} />)

    await waitFor(() => {
      expect(screen.getByText('Santri Satu')).toBeTruthy()
    })
    expect(
      screen.getByText(/secara global belum tersedia pada api daftar santri/i),
    ).toBeTruthy()

    // Select both students
    await user.click(screen.getByRole('button', { name: /pilih halaman ini/i }))
    expect(screen.getByText('2 / 100 dipilih')).toBeTruthy()

    // Pick target dormitory & active class
    await user.click(screen.getByLabelText(/asrama tujuan/i))
    await user.click(
      await screen.findByRole('option', { name: /asrama al-faruq/i }),
    )
    await user.click(screen.getByLabelText(/kelas aktif tujuan/i))
    await user.click(
      await screen.findByRole('option', { name: /kelas 1a — fan jurumiyah/i }),
    )

    // 1. First transfer returns 409 -> atomic rollback notice (0 santri berubah)
    await user.click(
      screen.getByRole('button', { name: /tinjau & konfirmasi batch/i }),
    )
    await user.click(
      screen.getByRole('button', { name: /ya, jalankan untuk 2 santri/i }),
    )
    await waitFor(() => {
      expect(
        screen.getByText(/seluruh batch dibatalkan \(0 santri berubah\)/i),
      ).toBeTruthy()
    })

    // 2. Retry transfer -> 200 OK
    await user.click(
      screen.getByRole('button', { name: /tinjau & konfirmasi batch/i }),
    )
    await user.click(
      screen.getByRole('button', { name: /ya, jalankan untuk 2 santri/i }),
    )
    await waitFor(() => {
      expect(
        screen.getByText(/pindah kelas \/ asrama \+ kelas berhasil/i),
      ).toBeTruthy()
    })

    // 3. Switch to move-dormitory (no class required) & submit for 1 student
    await user.click(
      screen.getByRole('tab', { name: /pindah asrama \(tanpa kelas\)/i }),
    )
    await user.click(screen.getByLabelText('Pilih Santri Satu'))
    await user.click(
      screen.getByRole('button', { name: /tinjau & konfirmasi batch/i }),
    )
    await user.click(
      screen.getByRole('button', { name: /ya, jalankan untuk 1 santri/i }),
    )
    await waitFor(() => {
      expect(
        screen.getByText(/pindah asrama \(tanpa kelas\) berhasil/i),
      ).toBeTruthy()
    })
    expect(lastMoveBody).toMatchObject({
      studentIds: [STUDENT_1_ID],
      targetDormitoryId: DORM_1_ID,
    })
    enrollView.unmount()

    // 4. V0b adjustment: empty active classes disables initial placement submit
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA'],
            perms: [
              ['student', 'view'],
              ['student', 'edit'],
            ],
          })
        }
        if (url.endsWith(`/api/v1/students/${STUDENT_1_ID}`)) {
          return jsonResponse(200, {
            data: {
              id: STUDENT_1_ID,
              nis: '20260001',
              externalMemberId: 'ANG-001',
              name: 'Santri Tanpa Kelas Aktif',
              groupScope: 'PUTRA',
              status: 'ACTIVE',
              dormitory: { id: DORM_1_ID, name: 'Asrama Al-Faruq' },
              class: null,
            },
            meta: { requestId: '00000000-0000-4000-8000-000000000950' },
          })
        }
        if (url.includes(`/api/v1/students/${STUDENT_1_ID}/history`)) {
          return jsonResponse(200, {
            data: [],
            meta: {
              requestId: '00000000-0000-4000-8000-000000000951',
              pagination: { page: 1, limit: 25, total: 0, totalPages: 0 },
            },
          })
        }
        if (url.endsWith('/api/v1/student-placement-options')) {
          return jsonResponse(200, {
            data: {
              dormitories: [
                { id: DORM_1_ID, name: 'Asrama Al-Faruq', groupScope: 'PUTRA' },
              ],
              classes: [],
            },
            meta: { requestId: '00000000-0000-4000-8000-000000000952' },
          })
        }
        throw new Error(`Unexpected fetch in V0b check: ${url}`)
      },
    )

    render(<App initialEntries={[`/students/${STUDENT_1_ID}`]} />)
    const actionsSection = await screen.findByRole('region', {
      name: /aksi pengelolaan santri/i,
    })
    await waitFor(() => {
      expect(
        within(actionsSection).getByText(
          /tidak ada kelas aktif yang tersedia pada asrama ini/i,
        ),
      ).toBeTruthy()
    })
    expect(
      within(actionsSection)
        .getByRole('button', { name: /simpan penempatan awal/i })
        .hasAttribute('disabled'),
    ).toBe(true)
  })

  it('invalidates batch confirmation when effective date changes and warns about uncertain outcome on network/timeout errors', async () => {
    let transferAttempts = 0
    let submittedTransferDate: string | null = null

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA'],
            perms: [
              ['student', 'view'],
              ['student', 'edit'],
            ],
          })
        }
        if (url.includes('/api/v1/students?')) {
          return jsonResponse(200, {
            data: [
              {
                id: STUDENT_1_ID,
                nis: '20260001',
                externalMemberId: 'ANG-001',
                name: 'Santri Satu',
                groupScope: 'PUTRA',
                status: 'ACTIVE',
                dormitory: { id: DORM_1_ID, name: 'Asrama Al-Faruq' },
                class: {
                  id: CLASS_1_ID,
                  name: 'Kelas 1A',
                  track: { id: TRACK_1_ID, name: 'Fan Jurumiyah' },
                },
              },
            ],
            meta: {
              requestId: '00000000-0000-4000-8000-000000000960',
              pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
            },
          })
        }
        if (url.endsWith('/api/v1/student-placement-options')) {
          return jsonResponse(200, {
            data: {
              dormitories: [
                { id: DORM_1_ID, name: 'Asrama Al-Faruq', groupScope: 'PUTRA' },
              ],
              classes: [
                {
                  id: CLASS_1_ID,
                  name: 'Kelas 1A',
                  dormitoryId: DORM_1_ID,
                  trackId: TRACK_1_ID,
                  trackName: 'Fan Jurumiyah',
                },
              ],
            },
            meta: { requestId: '00000000-0000-4000-8000-000000000961' },
          })
        }
        if (url.endsWith('/api/v1/enrollments/transfer') && method === 'POST') {
          transferAttempts += 1
          const body = init?.body
            ? (JSON.parse(String(init.body)) as { date: string })
            : null
          submittedTransferDate = body?.date ?? null
          if (transferAttempts === 1) {
            throw new TypeError('Failed to fetch')
          }
          return jsonResponse(
            504,
            {
              error: {
                code: 'DEPENDENCY_TIMEOUT',
                message: 'Permintaan melewati batas waktu.',
                details: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000962' },
            },
            '00000000-0000-4000-8000-000000000962',
          )
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`)
      },
    )

    const user = userEvent.setup()
    render(<App initialEntries={['/academic/enrollments']} />)

    await waitFor(() => {
      expect(screen.getByText('Santri Satu')).toBeTruthy()
    })

    await user.click(screen.getByLabelText('Pilih Santri Satu'))
    await user.click(screen.getByLabelText(/asrama tujuan/i))
    await user.click(
      await screen.findByRole('option', { name: /asrama al-faruq/i }),
    )
    await user.click(screen.getByLabelText(/kelas aktif tujuan/i))
    await user.click(
      await screen.findByRole('option', { name: /kelas 1a — fan jurumiyah/i }),
    )

    // 1. Set initial date and open confirmation box
    const dateInput = screen.getByLabelText(/tanggal efektif/i)
    await user.clear(dateInput)
    await user.type(dateInput, '2026-12-01')
    await user.click(
      screen.getByRole('button', { name: /tinjau & konfirmasi batch/i }),
    )
    expect(
      screen.getByText('Konfirmasi Permintaan Batch Atomik'),
    ).toBeTruthy()

    // 2. Edit effective date -> confirmation box MUST close immediately
    await user.clear(dateInput)
    await user.type(dateInput, '2026-12-05')
    expect(
      screen.queryByText('Konfirmasi Permintaan Batch Atomik'),
    ).toBeNull()

    // 3. Re-confirm -> submits updated date '2026-12-05', network drop -> uncertain outcome warning (NOT "dibatalkan")
    await user.click(
      screen.getByRole('button', { name: /tinjau & konfirmasi batch/i }),
    )
    await user.click(
      screen.getByRole('button', { name: /ya, jalankan untuk 1 santri/i }),
    )
    await waitFor(() => {
      expect(
        screen.getByText(/status permintaan batch belum dapat dipastikan/i),
      ).toBeTruthy()
    })
    expect(submittedTransferDate).toBe('2026-12-05')
    expect(
      screen.getByText(/periksa daftar dan riwayat santri terlebih dahulu/i),
    ).toBeTruthy()
    expect(screen.queryByText(/0 santri berubah/i)).toBeNull()
    expect(
      screen.queryByText(/permintaan batch dibatalkan secara atomik/i),
    ).toBeNull()

    // 4. Timeout 504 -> also reports uncertain outcome warning (NOT "dibatalkan")
    await user.click(
      screen.getByRole('button', { name: /tinjau & konfirmasi batch/i }),
    )
    await user.click(
      screen.getByRole('button', { name: /ya, jalankan untuk 1 santri/i }),
    )
    await waitFor(() => {
      expect(
        screen.getByText(/status permintaan batch belum dapat dipastikan/i),
      ).toBeTruthy()
    })
    expect(
      screen.getByText('ID permintaan: 00000000-0000-4000-8000-000000000962'),
    ).toBeTruthy()
    expect(screen.queryByText(/0 santri berubah/i)).toBeNull()
    expect(
      screen.queryByText(/permintaan batch dibatalkan secara atomik/i),
    ).toBeNull()
  })

  it('selects and edits homeroom teacher on class dialogs with 409 conflict feedback', async () => {
    const TEACHER_BUSY_ID = '00000000-0000-4000-8000-000000000901'
    const TEACHER_FREE_ID = '00000000-0000-4000-8000-000000000902'
    const CLASS_3_ID = '00000000-0000-4000-8000-000000000503'

    let currentStructure = sampleStructure()
    let createBodySeen: Record<string, unknown> = {}
    let patchBodySeen: Record<string, unknown> = {}

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse({
            allDormitories: true,
            groups: ['PUTRA'],
            perms: [
              ['dormitory', 'view'],
              ['dormitory', 'edit'],
              ['teacher', 'view'],
            ],
          })
        }
        if (
          url.endsWith(`/api/v1/dormitories/${DORM_1_ID}`) &&
          method === 'GET'
        ) {
          return jsonResponse(200, {
            data: {
              id: currentStructure.id,
              name: currentStructure.name,
              groupScope: currentStructure.groupScope,
              level: currentStructure.level,
            },
            meta: { requestId: '00000000-0000-4000-8000-000000000970' },
          })
        }
        if (url.endsWith(`/api/v1/dormitories/${DORM_1_ID}/structure`)) {
          return jsonResponse(200, {
            data: currentStructure,
            meta: { requestId: '00000000-0000-4000-8000-000000000971' },
          })
        }
        if (url.startsWith('/api/v1/teachers?') && method === 'GET') {
          return jsonResponse(200, {
            data: [
              {
                id: TEACHER_BUSY_ID,
                name: 'Ustadz Sibuk',
                active: true,
                dormitories: [
                  {
                    id: DORM_1_ID,
                    name: 'Asrama Al-Faruq',
                    groupScope: 'PUTRA',
                  },
                ],
              },
              {
                id: TEACHER_FREE_ID,
                name: 'Ustadz Rijal',
                active: true,
                dormitories: [
                  {
                    id: DORM_1_ID,
                    name: 'Asrama Al-Faruq',
                    groupScope: 'PUTRA',
                  },
                ],
              },
            ],
            meta: {
              requestId: '00000000-0000-4000-8000-000000000972',
              pagination: { page: 1, limit: 50, total: 2, totalPages: 1 },
            },
          })
        }
        if (
          url.endsWith(`/api/v1/dormitories/${DORM_1_ID}/classes`) &&
          method === 'POST'
        ) {
          const body = JSON.parse(String(init?.body)) as {
            name: string
            trackId: string
            homeroomTeacherId?: string | null
          }
          createBodySeen = body
          if (body.homeroomTeacherId === TEACHER_BUSY_ID) {
            return jsonResponse(409, {
              error: {
                code: 'CONFLICT',
                message:
                  'Pengajar yang dipilih sudah menjadi wali kelas aktif pada kelas lain.',
                details: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000973' },
            })
          }
          currentStructure = {
            ...currentStructure,
            tracks: currentStructure.tracks.map((tr) =>
              tr.id === TRACK_1_ID
                ? {
                    ...tr,
                    classes: [
                      ...tr.classes,
                      {
                        id: CLASS_3_ID,
                        name: body.name,
                        active: true,
                        teacherName: null,
                        homeroomTeacherId: body.homeroomTeacherId ?? null,
                        homeroomTeacherName:
                          body.homeroomTeacherId === TEACHER_FREE_ID
                            ? 'Ustadz Rijal'
                            : null,
                      },
                    ],
                  }
                : tr,
            ),
          }
          return jsonResponse(201, {
            data: { id: CLASS_3_ID },
            meta: { requestId: '00000000-0000-4000-8000-000000000974' },
          })
        }
        if (
          url.endsWith(`/api/v1/classes/${CLASS_3_ID}`) &&
          method === 'PATCH'
        ) {
          const body = JSON.parse(String(init?.body)) as {
            name: string
            active: boolean
            homeroomTeacherId?: string | null
          }
          patchBodySeen = body
          currentStructure = {
            ...currentStructure,
            tracks: currentStructure.tracks.map((tr) =>
              tr.id === TRACK_1_ID
                ? {
                    ...tr,
                    classes: tr.classes.map((cls) =>
                      cls.id === CLASS_3_ID
                        ? {
                            ...cls,
                            name: body.name,
                            active: body.active,
                            homeroomTeacherId: body.homeroomTeacherId ?? null,
                            homeroomTeacherName:
                              body.homeroomTeacherId === TEACHER_FREE_ID
                                ? 'Ustadz Rijal'
                                : null,
                          }
                        : cls,
                    ),
                  }
                : tr,
            ),
          }
          return jsonResponse(200, {
            data: { updated: true },
            meta: { requestId: '00000000-0000-4000-8000-000000000975' },
          })
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`)
      },
    )

    const user = userEvent.setup()
    render(<App initialEntries={[`/academic/dormitories/${DORM_1_ID}`]} />)

    await waitFor(() => {
      expect(
        screen.getByText(/belum tertaut pengajar \(teks arsip: Ustadz Ahmad\)/i),
      ).toBeTruthy()
    })

    // Create class with busy teacher -> 409 conflict, then switch to available teacher
    await user.click(screen.getByRole('button', { name: /tambah kelas/i }))
    const createDialog = await screen.findByRole('dialog')
    await user.type(
      within(createDialog).getByLabelText(/^nama kelas$/i),
      'Kelas 1B',
    )

    const homeroomTrigger = await within(createDialog).findByRole('combobox', {
      name: /^wali kelas \(pengajar aktif, opsional\)$/i,
    })
    await waitFor(() => {
      expect((homeroomTrigger as HTMLButtonElement).disabled).toBe(false)
    })
    await user.click(homeroomTrigger)
    await user.click(await screen.findByRole('option', { name: 'Ustadz Sibuk' }))
    await user.click(
      within(createDialog).getByRole('button', { name: /simpan kelas/i }),
    )

    expect(
      await within(createDialog).findByText(/pemilihan wali kelas ditolak/i),
    ).toBeTruthy()
    expect(createBodySeen.homeroomTeacherId).toBe(TEACHER_BUSY_ID)

    await user.click(homeroomTrigger)
    await user.click(await screen.findByRole('option', { name: 'Ustadz Rijal' }))
    await user.click(
      within(createDialog).getByRole('button', { name: /simpan kelas/i }),
    )

    await waitFor(() => {
      expect(screen.getByText('Kelas 1B')).toBeTruthy()
      expect(screen.getByText('Ustadz Rijal')).toBeTruthy()
    })
    expect(createBodySeen.homeroomTeacherId).toBe(TEACHER_FREE_ID)

    // Edit class -> clear homeroom teacher back to empty
    const editButtons = screen.getAllByRole('button', { name: /ubah kelas/i })
    await user.click(editButtons[1])
    const editDialog = await screen.findByRole('dialog')
    const editHomeroomTrigger = await within(editDialog).findByRole(
      'combobox',
      {
        name: /^wali kelas \(pengajar aktif, opsional\)$/i,
      },
    )
    await waitFor(() => {
      expect((editHomeroomTrigger as HTMLButtonElement).disabled).toBe(false)
    })
    await user.click(editHomeroomTrigger)
    await user.click(
      await screen.findByRole('option', { name: 'Belum ada wali kelas' }),
    )
    await user.click(
      within(editDialog).getByRole('button', { name: /simpan perubahan/i }),
    )

    await waitFor(() => {
      expect(screen.queryByText('Ustadz Rijal')).toBeNull()
    })
    expect(patchBodySeen.homeroomTeacherId).toBeNull()
  })
})
