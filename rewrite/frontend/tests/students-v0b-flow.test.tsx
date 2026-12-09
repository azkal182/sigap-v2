import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import type { Student, StudentHistoryEvent } from '@/features/students'
import { setCsrfToken } from '@/lib/api-client'

const DORM_PUTRA_ID = '00000000-0000-4000-8000-000000000301'
const DORM_PUTRI_ID = '00000000-0000-4000-8000-000000000302'
const CLASS_PUTRA_ID = '00000000-0000-4000-8000-000000000501'
const TRACK_ID = '00000000-0000-4000-8000-000000000401'
const STUDENT_ID = '00000000-0000-4000-8000-000000000610'

function jsonResponse(
  status: number,
  body: unknown,
  requestId = '00000000-0000-4000-8000-000000000800',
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
    meta: { requestId: '00000000-0000-4000-8000-000000000801' },
  })
}

function authenticatedMeResponse() {
  return jsonResponse(200, {
    data: {
      user: {
        id: '00000000-0000-4000-8000-000000000001',
        username: 'petugas-akademik',
        name: 'Petugas Akademik',
        role: {
          id: '00000000-0000-4000-8000-000000000101',
          name: 'ADMIN_AKADEMIK',
        },
      },
      csrfToken: 'csrf-v0b-test',
    },
    meta: { requestId: '00000000-0000-4000-8000-000000000802' },
  })
}

function accessResponse(actions: string[]) {
  return jsonResponse(200, {
    data: {
      allDormitories: true,
      permissions: actions.map((action, idx) => ({
        id: `00000000-0000-4000-8000-00000000070${idx + 1}`,
        resource: 'student',
        action,
      })),
      groupScopes: ['PUTRA', 'PUTRI'],
      dormitories: [
        { id: DORM_PUTRA_ID, name: 'Asrama Al-Faruq', groupScope: 'PUTRA' },
        { id: DORM_PUTRI_ID, name: 'Asrama Khadijah', groupScope: 'PUTRI' },
      ],
    },
    meta: { requestId: '00000000-0000-4000-8000-000000000803' },
  })
}

function placementOptionsResponse() {
  return jsonResponse(200, {
    data: {
      dormitories: [
        { id: DORM_PUTRA_ID, name: 'Asrama Al-Faruq', groupScope: 'PUTRA' },
        { id: DORM_PUTRI_ID, name: 'Asrama Khadijah', groupScope: 'PUTRI' },
      ],
      classes: [
        {
          id: CLASS_PUTRA_ID,
          name: 'Kelas 1A',
          dormitoryId: DORM_PUTRA_ID,
          trackId: TRACK_ID,
          trackName: 'Fan Alfiyah',
        },
      ],
    },
    meta: { requestId: '00000000-0000-4000-8000-000000000804' },
  })
}

describe('App V0b student creation, identity refresh, lifecycle, and history flows', () => {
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

  it('handles 503 member search, creates student with CSRF, and adapts Sidebar for student:add-only actor', async () => {
    let searchCalls = 0
    let createCalls = 0
    let lastCreateCsrf: string | null = null
    let lastCreateBody: unknown = null

    const createdStudent: Student = {
      id: STUDENT_ID,
      nis: '20260099',
      externalMemberId: 'ANG-099',
      name: 'Santri Baru Putra',
      groupScope: 'PUTRA',
      status: 'ACTIVE',
      dormitory: { id: DORM_PUTRA_ID, name: 'Asrama Al-Faruq' },
      class: null,
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authenticatedMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessResponse(['view', 'add'])
        }
        if (url.includes('/api/v1/students?')) {
          return jsonResponse(200, {
            data: [],
            meta: {
              requestId: '00000000-0000-4000-8000-000000000805',
              pagination: { page: 1, limit: 25, total: 0, totalPages: 0 },
            },
          })
        }
        if (url.endsWith('/api/v1/student-placement-options')) {
          return placementOptionsResponse()
        }
        if (
          url.endsWith('/api/v1/external-members/search') &&
          method === 'POST'
        ) {
          searchCalls += 1
          if (searchCalls === 1) {
            return jsonResponse(
              503,
              {
                error: {
                  code: 'SERVICE_UNAVAILABLE',
                  message: 'Layanan belum siap.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000000806' },
              },
              '00000000-0000-4000-8000-000000000806',
            )
          }
          return jsonResponse(
            200,
            {
              data: [
                {
                  memberId: 'ANG-099',
                  nis: '20260099',
                  name: 'Santri Baru Putra',
                  groupScope: 'PUTRA',
                },
              ],
              meta: { requestId: '00000000-0000-4000-8000-000000000807' },
            },
            '00000000-0000-4000-8000-000000000807',
          )
        }
        if (url.endsWith('/api/v1/students') && method === 'POST') {
          createCalls += 1
          const headers = new Headers(init?.headers)
          lastCreateCsrf = headers.get('x-csrf-token')
          lastCreateBody = init?.body ? JSON.parse(String(init.body)) : null
          if (createCalls === 1) {
            return jsonResponse(
              409,
              {
                error: {
                  code: 'CONFLICT',
                  message: 'Data bertabrakan dengan data yang ada.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000000808' },
              },
              '00000000-0000-4000-8000-000000000808',
            )
          }
          return jsonResponse(
            201,
            {
              data: { id: STUDENT_ID },
              meta: { requestId: '00000000-0000-4000-8000-000000000809' },
            },
            '00000000-0000-4000-8000-000000000809',
          )
        }
        if (url.endsWith(`/api/v1/students/${STUDENT_ID}`)) {
          return jsonResponse(200, {
            data: createdStudent,
            meta: { requestId: '00000000-0000-4000-8000-000000000810' },
          })
        }
        if (url.includes(`/api/v1/students/${STUDENT_ID}/history`)) {
          return jsonResponse(200, {
            data: [],
            meta: {
              requestId: '00000000-0000-4000-8000-000000000811',
              pagination: { page: 1, limit: 25, total: 0, totalPages: 0 },
            },
          })
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`)
      },
    )

    const user = userEvent.setup()
    const firstRender = render(<App initialEntries={['/students']} />)

    const addLink = await screen.findByRole('link', { name: /tambah santri/i })
    await user.click(addLink)

    const searchInput = await screen.findByLabelText(/kata kunci pencarian anggota/i)
    await user.type(searchInput, 'Santri Baru')
    await user.click(screen.getByRole('button', { name: /cari anggota/i }))

    // 1. 503 unavailable shown cleanly with requestId
    await waitFor(() => {
      expect(
        screen.getByText(/layanan identitas anggota belum tersedia/i),
      ).toBeTruthy()
    })
    expect(
      screen.getByText('ID permintaan: 00000000-0000-4000-8000-000000000806'),
    ).toBeTruthy()

    // 2. Retry search -> succeeds -> select member (dormitory auto-selected because only 1 Putra dorm)
    await user.click(screen.getByRole('button', { name: /cari anggota/i }))
    await waitFor(() => {
      expect(screen.getByText('Santri Baru Putra')).toBeTruthy()
    })
    await user.click(screen.getByRole('button', { name: /^pilih$/i }))

    // 3. First submit returns 409 conflict
    await user.click(screen.getByRole('button', { name: /simpan santri/i }))
    await waitFor(() => {
      expect(
        screen.getByText(/data memerlukan rekonsiliasi \/ duplikat/i),
      ).toBeTruthy()
    })
    expect(lastCreateCsrf).toBe('csrf-v0b-test')
    expect(lastCreateBody).toEqual({
      memberId: 'ANG-099',
      dormitoryId: DORM_PUTRA_ID,
    })

    // 4. Second submit returns 201 -> navigates to detail with success banner
    await user.click(screen.getByRole('button', { name: /simpan santri/i }))
    const detailSection = await screen.findByRole('region', {
      name: /detail santri akademik/i,
    })
    await waitFor(() => {
      expect(
        within(detailSection).getByText('Santri Baru Berhasil Ditambahkan'),
      ).toBeTruthy()
    })
    firstRender.unmount()

    // 5. Actor with ONLY student:add sees "Tambah Santri" in Sidebar and stays on /students/new after create
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authenticatedMeResponse()
        if (url.endsWith('/api/v1/access/me')) return accessResponse(['add'])
        if (url.endsWith('/api/v1/student-placement-options')) {
          return placementOptionsResponse()
        }
        if (
          url.endsWith('/api/v1/external-members/search') &&
          method === 'POST'
        ) {
          return jsonResponse(200, {
            data: [
              {
                memberId: 'ANG-100',
                nis: null,
                name: 'Santri Tambah Saja',
                groupScope: 'PUTRA',
              },
            ],
            meta: { requestId: '00000000-0000-4000-8000-000000000812' },
          })
        }
        if (url.endsWith('/api/v1/students') && method === 'POST') {
          return jsonResponse(
            201,
            {
              data: { id: STUDENT_ID },
              meta: { requestId: '00000000-0000-4000-8000-000000000813' },
            },
            '00000000-0000-4000-8000-000000000813',
          )
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`)
      },
    )

    render(<App initialEntries={['/']} />)
    const addSidebarLink = await screen.findByRole('link', {
      name: /tambah santri/i,
    })
    expect(
      screen.queryByRole('link', { name: /data & riwayat santri/i }),
    ).toBeNull()
    await user.click(addSidebarLink)

    const searchBox = await screen.findByLabelText(/kata kunci pencarian anggota/i)
    await user.type(searchBox, 'ANG-100')
    await user.click(screen.getByRole('button', { name: /cari anggota/i }))
    await screen.findByText('Santri Tambah Saja')
    await user.click(screen.getByRole('button', { name: /^pilih$/i }))
    await user.click(screen.getByRole('button', { name: /simpan santri/i }))

    await waitFor(() => {
      expect(screen.getByText('Santri Baru Berhasil Ditambahkan')).toBeTruthy()
    })
    expect(screen.getByText(/tidak memiliki izin student:view/i)).toBeTruthy()
  })

  it('blocks placement form on 503 options failure, then supports initial placement, validated exit with confirmation, and reactivation with 409 handling', async () => {
    let optionsCalls = 0
    let reactivateCalls = 0

    let currentStudent: Student = {
      id: STUDENT_ID,
      nis: '20260099',
      externalMemberId: 'ANG-099',
      name: 'Santri Lifecycle',
      groupScope: 'PUTRA',
      status: 'ACTIVE',
      dormitory: { id: DORM_PUTRA_ID, name: 'Asrama Al-Faruq' },
      class: null,
    }

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (url.endsWith('/api/v1/auth/me')) return authenticatedMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessResponse(['view', 'edit'])
        }
        if (url.endsWith(`/api/v1/students/${STUDENT_ID}`)) {
          return jsonResponse(200, {
            data: currentStudent,
            meta: { requestId: '00000000-0000-4000-8000-000000000820' },
          })
        }
        if (url.includes(`/api/v1/students/${STUDENT_ID}/history`)) {
          return jsonResponse(200, {
            data: [],
            meta: {
              requestId: '00000000-0000-4000-8000-000000000821',
              pagination: { page: 1, limit: 25, total: 0, totalPages: 0 },
            },
          })
        }
        if (url.endsWith('/api/v1/student-placement-options')) {
          optionsCalls += 1
          if (optionsCalls === 1) {
            return jsonResponse(
              503,
              {
                error: {
                  code: 'SERVICE_UNAVAILABLE',
                  message: 'Katalog penempatan sedang tidak tersedia.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000000822' },
              },
              '00000000-0000-4000-8000-000000000822',
            )
          }
          return placementOptionsResponse()
        }
        if (
          url.endsWith(`/api/v1/students/${STUDENT_ID}/placement`) &&
          method === 'POST'
        ) {
          currentStudent = {
            ...currentStudent,
            class: {
              id: CLASS_PUTRA_ID,
              name: 'Kelas 1A',
              track: { id: TRACK_ID, name: 'Fan Alfiyah' },
            },
          }
          return jsonResponse(200, {
            data: { updated: true },
            meta: { requestId: '00000000-0000-4000-8000-000000000823' },
          })
        }
        if (
          url.endsWith(`/api/v1/students/${STUDENT_ID}/exit`) &&
          method === 'POST'
        ) {
          currentStudent = {
            ...currentStudent,
            status: 'INACTIVE',
            dormitory: null,
            class: null,
          }
          return jsonResponse(200, {
            data: { updated: true },
            meta: { requestId: '00000000-0000-4000-8000-000000000824' },
          })
        }
        if (
          url.endsWith(`/api/v1/students/${STUDENT_ID}/reactivate`) &&
          method === 'POST'
        ) {
          reactivateCalls += 1
          if (reactivateCalls === 1) {
            return jsonResponse(
              409,
              {
                error: {
                  code: 'CONFLICT',
                  message: 'Status atau riwayat memerlukan rekonsiliasi.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000000825' },
              },
              '00000000-0000-4000-8000-000000000825',
            )
          }
          currentStudent = {
            ...currentStudent,
            status: 'ACTIVE',
            dormitory: { id: DORM_PUTRA_ID, name: 'Asrama Al-Faruq' },
            class: {
              id: CLASS_PUTRA_ID,
              name: 'Kelas 1A',
              track: { id: TRACK_ID, name: 'Fan Alfiyah' },
            },
          }
          return jsonResponse(200, {
            data: { updated: true },
            meta: { requestId: '00000000-0000-4000-8000-000000000826' },
          })
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`)
      },
    )

    const user = userEvent.setup()
    render(<App initialEntries={[`/students/${STUDENT_ID}`]} />)

    // 1. Placement options 503 blocks placement form & shows retry
    const actionsSection = await screen.findByRole('region', {
      name: /aksi pengelolaan santri/i,
    })
    await waitFor(() => {
      expect(
        within(actionsSection).getByText(/gagal memuat opsi penempatan/i),
      ).toBeTruthy()
    })
    expect(
      within(actionsSection).queryByRole('button', {
        name: /simpan penempatan awal/i,
      }),
    ).toBeNull()

    // 2. Retry placement options -> form opens with locked dormitory -> submit initial placement
    await user.click(
      within(actionsSection).getByRole('button', { name: /coba lagi/i }),
    )
    await waitFor(() => {
      expect(
        within(actionsSection).getByLabelText(/kelas akademik/i),
      ).toBeTruthy()
    })
    const lockedDorm = within(actionsSection).getByLabelText(
      /asrama/i,
    ) as HTMLInputElement
    expect(lockedDorm.disabled).toBe(true)
    expect(lockedDorm.value).toBe('Asrama Al-Faruq')

    await user.click(within(actionsSection).getByLabelText(/kelas akademik/i))
    await user.click(
      await screen.findByRole('option', { name: /kelas 1a — fan alfiyah/i }),
    )
    await user.click(
      within(actionsSection).getByRole('button', {
        name: /simpan penempatan awal/i,
      }),
    )

    await waitFor(() => {
      expect(screen.getByText('Penempatan Awal Berhasil Disimpan')).toBeTruthy()
    })

    // 3. Student is now ACTIVE with class -> Exit form is shown -> validate non-GRADUATED requires reason
    const updatedActions = screen.getByRole('region', {
      name: /aksi pengelolaan santri/i,
    })
    await user.click(within(updatedActions).getByLabelText(/jenis keluar/i))
    await user.click(
      await screen.findByRole('option', { name: 'Mengundurkan Diri' }),
    )
    await user.click(
      within(updatedActions).getByRole('button', {
        name: /catat keluar \/ lulus/i,
      }),
    )
    await waitFor(() => {
      expect(
        within(updatedActions).getByText(
          /alasan wajib diisi untuk jenis keluar selain lulus/i,
        ),
      ).toBeTruthy()
    })

    await user.type(
      within(updatedActions).getByLabelText(/alasan keluar/i),
      'Pindah domisili keluarga',
    )
    await user.click(
      within(updatedActions).getByRole('button', {
        name: /catat keluar \/ lulus/i,
      }),
    )
    await waitFor(() => {
      expect(
        within(updatedActions).getByText(/konfirmasi penutupan penempatan aktif/i),
      ).toBeTruthy()
    })
    await user.click(
      within(updatedActions).getByRole('button', {
        name: /ya, catat keluar \/ lulus/i,
      }),
    )

    await waitFor(() => {
      expect(
        screen.getByText('Status Keluar / Lulus Berhasil Dicatat'),
      ).toBeTruthy()
    })

    // 4. Student is now INACTIVE -> Reactivation form shown -> 409 conflict then 200 success
    const reactivateSection = screen.getByRole('region', {
      name: /aksi pengelolaan santri/i,
    })
    await waitFor(() => {
      expect(
        within(reactivateSection).getByText('Reaktivasi Santri Nonaktif'),
      ).toBeTruthy()
    })

    await user.click(within(reactivateSection).getByLabelText(/asrama/i))
    await user.click(
      await screen.findByRole('option', { name: 'Asrama Al-Faruq' }),
    )
    await user.click(
      within(reactivateSection).getByLabelText(/kelas akademik/i),
    )
    await user.click(
      await screen.findByRole('option', { name: /kelas 1a — fan alfiyah/i }),
    )
    await user.click(
      within(reactivateSection).getByRole('button', {
        name: /reaktivasi santri/i,
      }),
    )

    await waitFor(() => {
      expect(
        within(reactivateSection).getByText(/gagal mereaktivasi santri/i),
      ).toBeTruthy()
    })

    await user.click(
      within(reactivateSection).getByRole('button', {
        name: /reaktivasi santri/i,
      }),
    )
    await waitFor(() => {
      expect(screen.getByText('Santri Berhasil Direaktivasi')).toBeTruthy()
    })
  })

  it('refreshes identity (503, 409, 200) and displays student history with LEGACY_UNKNOWN basis, null startAt, and pagination', async () => {
    let refreshCalls = 0
    let currentStudent: Student = {
      id: STUDENT_ID,
      nis: '20260099',
      externalMemberId: 'ANG-099',
      name: 'Nama Lama Santri',
      groupScope: 'PUTRA',
      status: 'ACTIVE',
      dormitory: { id: DORM_PUTRA_ID, name: 'Asrama Al-Faruq' },
      class: {
        id: CLASS_PUTRA_ID,
        name: 'Kelas 1A',
        track: { id: TRACK_ID, name: 'Fan Alfiyah' },
      },
    }

    const page1Events: StudentHistoryEvent[] = [
      {
        id: '00000000-0000-4000-8000-000000000901',
        kind: 'class',
        startAt: '2025-07-01T08:00:00.000000',
        endAt: null,
        timeBasis: 'LEGACY_UNKNOWN',
        endTimeBasis: null,
        status: 'STUDYING',
        classId: CLASS_PUTRA_ID,
        dormitoryId: DORM_PUTRA_ID,
        className: 'Kelas 1A',
        teacherName: 'Ustadz Ahmad',
        dormitoryName: 'Asrama Al-Faruq',
        trackName: 'Fan Alfiyah',
        score: 88,
      },
      {
        id: '00000000-0000-4000-8000-000000000902',
        kind: 'legacyExit',
        startAt: null,
        endAt: null,
        timeBasis: 'LEGACY_UNKNOWN',
        endTimeBasis: null,
        status: 'LEGACY_EXIT',
        classId: null,
        dormitoryId: null,
        className: null,
        teacherName: null,
        dormitoryName: null,
        trackName: null,
        score: null,
        reason: 'Catatan keluar arsip lama',
        notes: 'Tanpa tanggal keluar tercatat',
      },
    ]

    const page2Events: StudentHistoryEvent[] = [
      {
        id: '00000000-0000-4000-8000-000000000903',
        kind: 'lifecycle',
        startAt: '2026-12-03T00:00:00',
        endAt: null,
        timeBasis: 'ASIA_JAKARTA',
        endTimeBasis: null,
        status: 'PLACED',
        classId: null,
        dormitoryId: DORM_PUTRA_ID,
        className: null,
        teacherName: null,
        dormitoryName: null,
        trackName: null,
        score: null,
        notes: 'Penempatan awal via V0b',
      },
    ]

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        if (url.endsWith('/api/v1/auth/me')) return authenticatedMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessResponse(['view', 'edit'])
        }
        if (url.endsWith('/api/v1/student-placement-options')) {
          return placementOptionsResponse()
        }
        if (url.endsWith(`/api/v1/students/${STUDENT_ID}`)) {
          return jsonResponse(200, {
            data: currentStudent,
            meta: { requestId: '00000000-0000-4000-8000-000000000830' },
          })
        }
        if (url.includes(`/api/v1/students/${STUDENT_ID}/history`)) {
          const parsed = new URL(url, 'http://127.0.0.1:5173')
          const page = Number(parsed.searchParams.get('page') ?? '1')
          return jsonResponse(200, {
            data: page === 2 ? page2Events : page1Events,
            meta: {
              requestId: `00000000-0000-4000-8000-00000000083${page}`,
              pagination: { page, limit: 25, total: 26, totalPages: 2 },
            },
          })
        }
        if (
          url.endsWith(`/api/v1/students/${STUDENT_ID}/refresh-identity`) &&
          method === 'POST'
        ) {
          refreshCalls += 1
          if (refreshCalls === 1) {
            return jsonResponse(503, {
              error: {
                code: 'SERVICE_UNAVAILABLE',
                message: 'Layanan belum siap.',
                details: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000834' },
            })
          }
          if (refreshCalls === 2) {
            return jsonResponse(409, {
              error: {
                code: 'CONFLICT',
                message: 'Identitas anggota memerlukan rekonsiliasi.',
                details: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000835' },
            })
          }
          currentStudent = {
            ...currentStudent,
            name: 'Nama Terbaru Santri',
            nis: '20269999',
          }
          return jsonResponse(200, {
            data: { updated: true },
            meta: { requestId: '00000000-0000-4000-8000-000000000836' },
          })
        }
        throw new Error(`Unexpected fetch: ${method} ${url}`)
      },
    )

    const user = userEvent.setup()
    render(<App initialEntries={[`/students/${STUDENT_ID}`]} />)

    // 1. Check history page 1: LEGACY_UNKNOWN preserved as raw source string + null startAt
    await user.click(
      await screen.findByRole('tab', { name: /Riwayat Akademik/i }),
    )
    const historySection = await screen.findByRole('region', {
      name: /riwayat akademik dan status santri/i,
    })
    await waitFor(() => {
      expect(within(historySection).getByText('2025-07-01 08:00:00')).toBeTruthy()
    })
    expect(
      within(historySection).getAllByText('Waktu Sumber (Zona Tidak Diketahui)')
        .length,
    ).toBeGreaterThan(0)
    expect(within(historySection).getByText('Tanggal tidak tercatat')).toBeTruthy()
    expect(
      within(historySection).getByText('Catatan keluar arsip lama'),
    ).toBeTruthy()
    expect(within(historySection).getByText('Ustadz Ahmad')).toBeTruthy()

    // 2. Paginate history to page 2 -> ASIA_JAKARTA formatted as WIB
    await user.click(
      within(historySection).getByRole('button', { name: /berikutnya/i }),
    )
    await waitFor(() => {
      expect(within(historySection).getByText('3 Des 2026 (WIB)')).toBeTruthy()
    })
    expect(
      within(historySection).getByText('Penempatan awal via V0b'),
    ).toBeTruthy()

    // 3. Refresh identity: 503 -> 409 -> 200
    await user.click(
      await screen.findByRole('tab', { name: /Aksi & Penempatan/i }),
    )
    const refreshBtn = await screen.findByRole('button', {
      name: /segarkan identitas/i,
    })
    await user.click(refreshBtn)
    await waitFor(() => {
      expect(
        screen.getByText(/layanan identitas anggota eksternal belum dikonfigurasi/i),
      ).toBeTruthy()
    })

    await user.click(refreshBtn)
    await waitFor(() => {
      expect(
        screen.getByText(/identitas anggota memerlukan rekonsiliasi/i),
      ).toBeTruthy()
    })

    await user.click(refreshBtn)
    await waitFor(() => {
      expect(screen.getByText('Identitas Santri Disegarkan')).toBeTruthy()
    })
    await waitFor(() => {
      expect(screen.getAllByText('Nama Terbaru Santri').length).toBeGreaterThan(0)
    })
    expect(screen.getAllByText('20269999').length).toBeGreaterThan(0)
  })
})
