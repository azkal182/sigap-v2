import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import { MyAccessProvider } from '@/features/access'
import { AuthSessionProvider } from '@/features/auth'
import { StudentDetailPage } from '@/features/students/pages/StudentDetailPage'
import { setCsrfToken } from '@/lib/api-client'

interface Deferred<T> {
  promise: Promise<T>
  resolve: (value: T) => void
  reject: (reason?: unknown) => void
}

function createDeferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (reason?: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

function jsonResponse(
  status: number,
  body: unknown,
  requestId = '00000000-0000-4000-8000-000000000200',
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
  return jsonResponse(
    200,
    {
      data: { status: 'ready' },
      meta: { requestId: '00000000-0000-4000-8000-000000000201' },
    },
    '00000000-0000-4000-8000-000000000201',
  )
}

function authenticatedMeResponse() {
  return jsonResponse(
    200,
    {
      data: {
        user: {
          id: '00000000-0000-4000-8000-000000000001',
          username: 'pengajar-putra',
          name: 'Ustadz Putra',
          role: {
            id: '00000000-0000-4000-8000-000000000101',
            name: 'PENGAJAR',
          },
        },
        csrfToken: 'csrf-v0-test',
      },
      meta: { requestId: '00000000-0000-4000-8000-000000000202' },
    },
    '00000000-0000-4000-8000-000000000202',
  )
}

function studentViewAccessResponse() {
  return jsonResponse(
    200,
    {
      data: {
        permissions: [
          {
            id: '00000000-0000-4000-8000-000000000701',
            resource: 'student',
            action: 'view',
          },
        ],
        groupScopes: ['PUTRA'],
        dormitories: [
          {
            id: '00000000-0000-4000-8000-000000000301',
            name: 'Asrama Al-Faruq',
            groupScope: 'PUTRA',
          },
        ],
      },
      meta: { requestId: '00000000-0000-4000-8000-000000000203' },
    },
    '00000000-0000-4000-8000-000000000203',
  )
}

describe('App V0 students list, filters, pagination, detail, and scope errors', () => {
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

  it('navigates from Sidebar to /students, displays scoped student list, filters by search and status, paginates, and opens student detail', async () => {
    const requestedUrls: string[] = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input)
        requestedUrls.push(url)

        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return authenticatedMeResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return studentViewAccessResponse()
        }
        if (url.includes('/api/v1/students?')) {
          const parsed = new URL(url, 'http://127.0.0.1:5173')
          const page = Number(parsed.searchParams.get('page') ?? '1')
          const search = parsed.searchParams.get('search') ?? ''
          const status = parsed.searchParams.get('status') ?? ''

          if (search === 'tidak-ada') {
            return jsonResponse(
              200,
              {
                data: [],
                meta: {
                  requestId: '00000000-0000-4000-8000-000000000210',
                  pagination: {
                    page: 1,
                    limit: 25,
                    total: 0,
                    totalPages: 0,
                  },
                },
              },
              '00000000-0000-4000-8000-000000000210',
            )
          }

          if (page === 2) {
            return jsonResponse(
              200,
              {
                data: [
                  {
                    id: '00000000-0000-4000-8000-000000000602',
                    nis: '20260002',
                    externalMemberId: null,
                    name: 'Santri Kedua Putra',
                    groupScope: 'PUTRA',
                    status: status || 'ACTIVE',
                    dormitory: {
                      id: '00000000-0000-4000-8000-000000000301',
                      name: 'Asrama Al-Faruq',
                    },
                    class: null,
                  },
                ],
                meta: {
                  requestId: '00000000-0000-4000-8000-000000000211',
                  pagination: {
                    page: 2,
                    limit: 25,
                    total: 26,
                    totalPages: 2,
                  },
                },
              },
              '00000000-0000-4000-8000-000000000211',
            )
          }

          return jsonResponse(
            200,
            {
              data: [
                {
                  id: '00000000-0000-4000-8000-000000000601',
                  nis: '20260001',
                  externalMemberId: 'ANG-001',
                  name: 'Santri Pertama Putra',
                  groupScope: 'PUTRA',
                  status: status || 'ACTIVE',
                  dormitory: {
                    id: '00000000-0000-4000-8000-000000000301',
                    name: 'Asrama Al-Faruq',
                  },
                  class: {
                    id: '00000000-0000-4000-8000-000000000501',
                    name: 'Kelas 1A',
                    track: {
                      id: '00000000-0000-4000-8000-000000000401',
                      name: 'Fan Alfiyah',
                    },
                  },
                },
              ],
              meta: {
                requestId: '00000000-0000-4000-8000-000000000212',
                pagination: {
                  page: 1,
                  limit: 25,
                  total: 26,
                  totalPages: 2,
                },
              },
            },
            '00000000-0000-4000-8000-000000000212',
          )
        }
        if (
          url.includes('/api/v1/students/00000000-0000-4000-8000-000000000602/history')
        ) {
          return jsonResponse(
            200,
            {
              data: [],
              meta: {
                requestId: '00000000-0000-4000-8000-000000000214',
                pagination: { page: 1, limit: 25, total: 0, totalPages: 0 },
              },
            },
            '00000000-0000-4000-8000-000000000214',
          )
        }
        if (
          url.endsWith('/api/v1/students/00000000-0000-4000-8000-000000000602')
        ) {
          return jsonResponse(
            200,
            {
              data: {
                id: '00000000-0000-4000-8000-000000000602',
                nis: '20260002',
                externalMemberId: 'ANG-002',
                name: 'Santri Kedua Putra',
                groupScope: 'PUTRA',
                status: 'ACTIVE',
                dormitory: {
                  id: '00000000-0000-4000-8000-000000000301',
                  name: 'Asrama Al-Faruq',
                },
                class: {
                  id: '00000000-0000-4000-8000-000000000501',
                  name: 'Kelas 1A',
                  track: {
                    id: '00000000-0000-4000-8000-000000000401',
                    name: 'Fan Alfiyah',
                  },
                },
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000213' },
            },
            '00000000-0000-4000-8000-000000000213',
          )
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      },
    )

    const user = userEvent.setup()
    render(<App initialEntries={['/']} />)

    // Navigate via Sidebar link "Data & Riwayat Santri"
    const studentsNavLink = await screen.findByRole('link', {
      name: /data & riwayat santri/i,
    })
    await user.click(studentsNavLink)

    const listSection = await screen.findByRole('region', {
      name: /daftar santri akademik/i,
    })

    await waitFor(() => {
      expect(
        within(listSection).getByText('Santri Pertama Putra'),
      ).toBeTruthy()
    })
    expect(within(listSection).getByText('20260001')).toBeTruthy()
    expect(within(listSection).getByText('Asrama Al-Faruq')).toBeTruthy()
    expect(within(listSection).getByText('Kelas 1A')).toBeTruthy()
    expect(within(listSection).getByText('Fan: Fan Alfiyah')).toBeTruthy()
    expect(within(listSection).getByText('26 Santri')).toBeTruthy()

    // Test search returning empty state + reset filter
    const searchInput = within(listSection).getByLabelText(/cari santri/i)
    await user.type(searchInput, 'tidak-ada')
    await user.click(
      within(listSection).getByRole('button', { name: /terapkan/i }),
    )

    await waitFor(() => {
      expect(
        within(listSection).getByText('Tidak ada data santri yang ditemukan'),
      ).toBeTruthy()
    })

    await user.click(
      within(listSection).getByRole('button', {
        name: /tampilkan semua dalam cakupan/i,
      }),
    )

    await waitFor(() => {
      expect(
        within(listSection).getByText('Santri Pertama Putra'),
      ).toBeTruthy()
    })

    // Test pagination -> Next page (page 2)
    await user.click(
      within(listSection).getByRole('button', { name: /berikutnya/i }),
    )

    await waitFor(() => {
      expect(within(listSection).getByText('Santri Kedua Putra')).toBeTruthy()
    })
    expect(within(listSection).getByText('20260002')).toBeTruthy()

    // Click Detail link to /students/00000000-0000-4000-8000-000000000602
    await user.click(within(listSection).getByRole('link', { name: /detail/i }))

    const detailSection = await screen.findByRole('region', {
      name: /detail santri akademik/i,
    })
    await waitFor(() => {
      expect(within(detailSection).getByText('ANG-002')).toBeTruthy()
    })
    expect(within(detailSection).getByText('Asrama Al-Faruq')).toBeTruthy()
    expect(within(detailSection).getByText('Kelas 1A')).toBeTruthy()
    expect(within(detailSection).getByText('Fan Alfiyah')).toBeTruthy()
    expect(
      within(detailSection).getByText(
        'ID permintaan: 00000000-0000-4000-8000-000000000213',
      ),
    ).toBeTruthy()
    expect(
      requestedUrls.some((u) =>
        u.includes('/api/v1/students/00000000-0000-4000-8000-000000000602'),
      ),
    ).toBe(true)
  })

  it('shows 403 FORBIDDEN alert when user lacks student:view permission and 404 NOT_FOUND when accessing out-of-scope student detail', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return authenticatedMeResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return studentViewAccessResponse()
        }
        if (url.includes('/api/v1/students?')) {
          return jsonResponse(
            403,
            {
              error: {
                code: 'FORBIDDEN',
                message: 'Akses ditolak.',
                details: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000220' },
            },
            '00000000-0000-4000-8000-000000000220',
          )
        }
        if (
          url.endsWith('/api/v1/students/00000000-0000-4000-8000-000000000999')
        ) {
          return jsonResponse(
            404,
            {
              error: {
                code: 'NOT_FOUND',
                message: 'Data tidak ditemukan.',
                details: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000221' },
            },
            '00000000-0000-4000-8000-000000000221',
          )
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      },
    )

    // 1. Forbidden list access
    const { unmount } = render(<App initialEntries={['/students']} />)

    const forbiddenSection = await screen.findByRole('region', {
      name: /daftar santri akademik/i,
    })
    await waitFor(() => {
      expect(
        within(forbiddenSection).getByText('Akses Data Santri Ditolak'),
      ).toBeTruthy()
    })
    expect(
      within(forbiddenSection).getByText(
        'ID permintaan: 00000000-0000-4000-8000-000000000220',
      ),
    ).toBeTruthy()

    unmount()

    // 2. Out-of-scope / nonexistent student detail (404 NOT_FOUND)
    render(
      <App
        initialEntries={['/students/00000000-0000-4000-8000-000000000999']}
      />,
    )

    const notFoundSection = await screen.findByRole('region', {
      name: /detail santri akademik/i,
    })
    await waitFor(() => {
      expect(
        within(notFoundSection).getByText('Santri Tidak Ditemukan'),
      ).toBeTruthy()
    })
    expect(
      within(notFoundSection).getByText(
        'ID permintaan: 00000000-0000-4000-8000-000000000221',
      ),
    ).toBeTruthy()
  })

  it('clears previous student detail and shows loading state while switching to another student ID', async () => {
    const secondDetailDeferred = createDeferred<Response>()
    const thirdDetailDeferred = createDeferred<Response>()
    const reloadSecondDetailDeferred = createDeferred<Response>()
    let secondDetailCalls = 0

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/api/v1/auth/me')) {
          return authenticatedMeResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return studentViewAccessResponse()
        }
        if (url.includes('/history')) {
          return jsonResponse(
            200,
            {
              data: [],
              meta: {
                requestId: '00000000-0000-4000-8000-000000000239',
                pagination: { page: 1, limit: 25, total: 0, totalPages: 0 },
              },
            },
            '00000000-0000-4000-8000-000000000239',
          )
        }
        if (
          url.endsWith('/api/v1/students/00000000-0000-4000-8000-000000000601')
        ) {
          return jsonResponse(
            200,
            {
              data: {
                id: '00000000-0000-4000-8000-000000000601',
                nis: '20260001',
                externalMemberId: 'ANG-001',
                name: 'Santri Pertama Putra',
                groupScope: 'PUTRA',
                status: 'ACTIVE',
                dormitory: {
                  id: '00000000-0000-4000-8000-000000000301',
                  name: 'Asrama Al-Faruq',
                },
                class: null,
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000231' },
            },
            '00000000-0000-4000-8000-000000000231',
          )
        }
        if (
          url.includes('/api/v1/students/00000000-0000-4000-8000-000000000602/history')
        ) {
          return jsonResponse(
            200,
            {
              data: [],
              meta: {
                requestId: '00000000-0000-4000-8000-000000000214',
                pagination: { page: 1, limit: 25, total: 0, totalPages: 0 },
              },
            },
            '00000000-0000-4000-8000-000000000214',
          )
        }
        if (
          url.endsWith('/api/v1/students/00000000-0000-4000-8000-000000000602')
        ) {
          secondDetailCalls += 1
          return secondDetailCalls === 1
            ? secondDetailDeferred.promise
            : reloadSecondDetailDeferred.promise
        }
        if (
          url.endsWith('/api/v1/students/00000000-0000-4000-8000-000000000603')
        ) {
          return thirdDetailDeferred.promise
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      },
    )

    function DetailRouteSwitcher() {
      const navigate = useNavigate()
      return (
        <div>
          <button
            type="button"
            onClick={() =>
              void navigate('/students/00000000-0000-4000-8000-000000000602')
            }
          >
            Buka Santri 2
          </button>
          <button
            type="button"
            onClick={() =>
              void navigate('/students/00000000-0000-4000-8000-000000000603')
            }
          >
            Buka Santri 3
          </button>
          <Routes>
            <Route path="/students/:id" element={<StudentDetailPage />} />
          </Routes>
        </div>
      )
    }

    const user = userEvent.setup()
    render(
      <MemoryRouter
        initialEntries={['/students/00000000-0000-4000-8000-000000000601']}
      >
        <AuthSessionProvider>
          <MyAccessProvider>
            <DetailRouteSwitcher />
          </MyAccessProvider>
        </AuthSessionProvider>
      </MemoryRouter>,
    )

    const detailSection = await screen.findByRole('region', {
      name: /detail santri akademik/i,
    })
    await waitFor(() => {
      expect(
        within(detailSection).getAllByText('Santri Pertama Putra').length,
      ).toBeGreaterThan(0)
    })
    expect(within(detailSection).getByText('ANG-001')).toBeTruthy()
    expect(
      within(detailSection).getByText(
        'ID permintaan: 00000000-0000-4000-8000-000000000231',
      ),
    ).toBeTruthy()

    // Switch to student 2 while response is pending
    await user.click(screen.getByRole('button', { name: 'Buka Santri 2' }))

    expect(screen.getByText('Memuat detail santri…')).toBeTruthy()
    expect(screen.queryByText('Santri Pertama Putra')).toBeNull()
    expect(screen.queryByText('ANG-001')).toBeNull()
    expect(screen.queryByText('20260001')).toBeNull()
    expect(
      screen.queryByText('ID permintaan: 00000000-0000-4000-8000-000000000231'),
    ).toBeNull()

    // Resolve student 2 response
    secondDetailDeferred.resolve(
      jsonResponse(
        200,
        {
          data: {
            id: '00000000-0000-4000-8000-000000000602',
            nis: '20260002',
            externalMemberId: 'ANG-002',
            name: 'Santri Kedua Putra',
            groupScope: 'PUTRA',
            status: 'ACTIVE',
            dormitory: {
              id: '00000000-0000-4000-8000-000000000301',
              name: 'Asrama Al-Faruq',
            },
            class: null,
          },
          meta: { requestId: '00000000-0000-4000-8000-000000000232' },
        },
        '00000000-0000-4000-8000-000000000232',
      ),
    )

    await waitFor(() => {
      expect(
        screen.getAllByText('Santri Kedua Putra').length,
      ).toBeGreaterThan(0)
    })
    expect(screen.getByText('ANG-002')).toBeTruthy()
    expect(
      screen.getByText('ID permintaan: 00000000-0000-4000-8000-000000000232'),
    ).toBeTruthy()

    // Switch to student 3 (pending), then back to student 2 (pending) — must stay loading
    await user.click(screen.getByRole('button', { name: 'Buka Santri 3' }))
    expect(screen.getByText('Memuat detail santri…')).toBeTruthy()
    expect(screen.queryByText('Santri Kedua Putra')).toBeNull()
    expect(screen.queryByText('ANG-002')).toBeNull()

    await user.click(screen.getByRole('button', { name: 'Buka Santri 2' }))
    expect(screen.getByText('Memuat detail santri…')).toBeTruthy()
    expect(screen.queryByText('Santri Kedua Putra')).toBeNull()
    expect(screen.queryByText('ANG-002')).toBeNull()

    reloadSecondDetailDeferred.resolve(
      jsonResponse(
        200,
        {
          data: {
            id: '00000000-0000-4000-8000-000000000602',
            nis: '20260002',
            externalMemberId: 'ANG-002',
            name: 'Santri Kedua Putra Terbaru',
            groupScope: 'PUTRA',
            status: 'ACTIVE',
            dormitory: {
              id: '00000000-0000-4000-8000-000000000301',
              name: 'Asrama Al-Faruq',
            },
            class: null,
          },
          meta: { requestId: '00000000-0000-4000-8000-000000000233' },
        },
        '00000000-0000-4000-8000-000000000233',
      ),
    )

    await waitFor(() => {
      expect(
        screen.getAllByText('Santri Kedua Putra Terbaru').length,
      ).toBeGreaterThan(0)
    })
  })

  it('clears previous student list and pagination metadata while page or filter requests are pending', async () => {
    const page2Deferred = createDeferred<Response>()
    const filteredDeferred = createDeferred<Response>()

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return authenticatedMeResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return studentViewAccessResponse()
        }
        if (url.includes('/api/v1/students?')) {
          const parsed = new URL(url, 'http://127.0.0.1:5173')
          const page = Number(parsed.searchParams.get('page') ?? '1')
          const search = parsed.searchParams.get('search') ?? ''

          if (search === 'Ahmad') {
            return filteredDeferred.promise
          }

          if (page === 2) {
            return page2Deferred.promise
          }

          return jsonResponse(
            200,
            {
              data: [
                {
                  id: '00000000-0000-4000-8000-000000000601',
                  nis: '20260001',
                  externalMemberId: 'ANG-001',
                  name: 'Santri Halaman Pertama',
                  groupScope: 'PUTRA',
                  status: 'ACTIVE',
                  dormitory: {
                    id: '00000000-0000-4000-8000-000000000301',
                    name: 'Asrama Al-Faruq',
                  },
                  class: null,
                },
              ],
              meta: {
                requestId: '00000000-0000-4000-8000-000000000241',
                pagination: {
                  page: 1,
                  limit: 25,
                  total: 26,
                  totalPages: 2,
                },
              },
            },
            '00000000-0000-4000-8000-000000000241',
          )
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      },
    )

    const user = userEvent.setup()
    render(<App initialEntries={['/students']} />)

    const listSection = await screen.findByRole('region', {
      name: /daftar santri akademik/i,
    })

    await waitFor(() => {
      expect(
        within(listSection).getByText('Santri Halaman Pertama'),
      ).toBeTruthy()
    })
    expect(within(listSection).getByText('26 Santri')).toBeTruthy()
    expect(
      within(listSection).getByText(
        'ID permintaan: 00000000-0000-4000-8000-000000000241',
      ),
    ).toBeTruthy()

    // Go to page 2 while response is pending
    await user.click(
      within(listSection).getByRole('button', { name: /berikutnya/i }),
    )

    expect(within(listSection).getByText('Memuat data santri…')).toBeTruthy()
    expect(within(listSection).getByText('Memuat halaman 2…')).toBeTruthy()
    expect(within(listSection).queryByText('Santri Halaman Pertama')).toBeNull()
    expect(within(listSection).queryByText('26 Santri')).toBeNull()
    expect(
      within(listSection).queryByText(/26 total santri dalam cakupan/i),
    ).toBeNull()
    expect(
      within(listSection).queryByText(
        'ID permintaan: 00000000-0000-4000-8000-000000000241',
      ),
    ).toBeNull()
    expect(
      within(listSection)
        .getByRole('button', { name: /sebelumnya/i })
        .hasAttribute('disabled'),
    ).toBe(true)
    expect(
      within(listSection)
        .getByRole('button', { name: /berikutnya/i })
        .hasAttribute('disabled'),
    ).toBe(true)

    // Resolve page 2
    page2Deferred.resolve(
      jsonResponse(
        200,
        {
          data: [
            {
              id: '00000000-0000-4000-8000-000000000602',
              nis: '20260002',
              externalMemberId: null,
              name: 'Santri Halaman Kedua',
              groupScope: 'PUTRA',
              status: 'ACTIVE',
              dormitory: {
                id: '00000000-0000-4000-8000-000000000301',
                name: 'Asrama Al-Faruq',
              },
              class: null,
            },
          ],
          meta: {
            requestId: '00000000-0000-4000-8000-000000000242',
            pagination: {
              page: 2,
              limit: 25,
              total: 26,
              totalPages: 2,
            },
          },
        },
        '00000000-0000-4000-8000-000000000242',
      ),
    )

    await waitFor(() => {
      expect(
        within(listSection).getByText('Santri Halaman Kedua'),
      ).toBeTruthy()
    })
    expect(
      within(listSection).getByText(
        'ID permintaan: 00000000-0000-4000-8000-000000000242',
      ),
    ).toBeTruthy()

    // Apply search filter while response is pending
    const searchInput = within(listSection).getByLabelText(/cari santri/i)
    await user.type(searchInput, 'Ahmad')
    await user.click(
      within(listSection).getByRole('button', { name: /terapkan/i }),
    )

    expect(within(listSection).getByText('Memuat data santri…')).toBeTruthy()
    expect(within(listSection).getByText('Memuat halaman 1…')).toBeTruthy()
    expect(within(listSection).queryByText('Santri Halaman Kedua')).toBeNull()
    expect(within(listSection).queryByText('26 Santri')).toBeNull()
    expect(
      within(listSection).queryByText(
        'ID permintaan: 00000000-0000-4000-8000-000000000242',
      ),
    ).toBeNull()

    // Resolve filtered result
    filteredDeferred.resolve(
      jsonResponse(
        200,
        {
          data: [
            {
              id: '00000000-0000-4000-8000-000000000605',
              nis: '20260005',
              externalMemberId: null,
              name: 'Ahmad Santri',
              groupScope: 'PUTRA',
              status: 'ACTIVE',
              dormitory: {
                id: '00000000-0000-4000-8000-000000000301',
                name: 'Asrama Al-Faruq',
              },
              class: null,
            },
          ],
          meta: {
            requestId: '00000000-0000-4000-8000-000000000243',
            pagination: {
              page: 1,
              limit: 25,
              total: 1,
              totalPages: 1,
            },
          },
        },
        '00000000-0000-4000-8000-000000000243',
      ),
    )

    await waitFor(() => {
      expect(within(listSection).getByText('Ahmad Santri')).toBeTruthy()
    })
    expect(within(listSection).getByText('1 Santri')).toBeTruthy()
    expect(
      within(listSection).getByText(
        'ID permintaan: 00000000-0000-4000-8000-000000000243',
      ),
    ).toBeTruthy()
  })

  it('displays missing externalMemberId warnings on student list/detail and allows manual editing with 409 conflict handling', async () => {
    const STUDENT_ID = '00000000-0000-4000-8000-000000000690'
    let studentRecord = {
      id: STUDENT_ID,
      nis: 'A20260099',
      externalMemberId: null as string | null,
      name: 'Zaid Tanpa ID Anggota',
      groupScope: 'PUTRA' as const,
      status: 'ACTIVE' as const,
      dormitory: {
        id: '00000000-0000-4000-8000-000000000301',
        name: 'Asrama Al-Faruq',
      },
      class: null,
    }

    let attempt = 0
    const patchBodies: Array<Record<string, unknown>> = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return authenticatedMeResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return jsonResponse(
            200,
            {
              data: {
                permissions: [
                  {
                    id: '00000000-0000-4000-8000-000000000201',
                    resource: 'student',
                    action: 'view',
                  },
                  {
                    id: '00000000-0000-4000-8000-000000000202',
                    resource: 'student',
                    action: 'edit',
                  },
                ],
                groupScopes: ['PUTRA'],
                dormitories: [
                  {
                    id: '00000000-0000-4000-8000-000000000301',
                    name: 'Asrama Al-Faruq',
                    groupScope: 'PUTRA',
                  },
                ],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000260' },
            },
            '00000000-0000-4000-8000-000000000260',
          )
        }
        if (url.includes('/api/v1/students?') && method === 'GET') {
          return jsonResponse(
            200,
            {
              data: [studentRecord],
              meta: {
                requestId: '00000000-0000-4000-8000-000000000261',
                pagination: { page: 1, limit: 25, total: 1, totalPages: 1 },
              },
            },
            '00000000-0000-4000-8000-000000000261',
          )
        }
        if (
          url.endsWith(`/api/v1/students/${STUDENT_ID}`) &&
          method === 'GET'
        ) {
          return jsonResponse(
            200,
            {
              data: studentRecord,
              meta: { requestId: '00000000-0000-4000-8000-000000000262' },
            },
            '00000000-0000-4000-8000-000000000262',
          )
        }
        if (
          url.endsWith(`/api/v1/students/${STUDENT_ID}/history`) ||
          url.endsWith(`/api/v1/students/${STUDENT_ID}/history?page=1&limit=10`)
        ) {
          return jsonResponse(
            200,
            {
              data: [],
              meta: {
                requestId: '00000000-0000-4000-8000-000000000263',
                pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
              },
            },
            '00000000-0000-4000-8000-000000000263',
          )
        }
        if (url.includes(`/api/v1/students/${STUDENT_ID}/attendance-history`)) {
          return jsonResponse(
            200,
            {
              data: [],
              meta: {
                requestId: '00000000-0000-4000-8000-000000000264',
                pagination: { page: 1, limit: 10, total: 0, totalPages: 0 },
              },
            },
            '00000000-0000-4000-8000-000000000264',
          )
        }
        if (url.endsWith('/api/v1/student-placement-options')) {
          return jsonResponse(
            200,
            {
              data: { dormitories: [], classes: [] },
              meta: { requestId: '00000000-0000-4000-8000-000000000265' },
            },
            '00000000-0000-4000-8000-000000000265',
          )
        }
        if (
          url.endsWith(`/api/v1/students/${STUDENT_ID}/external-member`) &&
          method === 'PATCH'
        ) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<
            string,
            unknown
          >
          patchBodies.push(parsed)
          attempt += 1
          if (attempt === 1) {
            return jsonResponse(
              409,
              {
                error: {
                  code: 'CONFLICT',
                  message: 'ID Anggota sudah dipakai santri lain.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000000266' },
              },
              '00000000-0000-4000-8000-000000000266',
            )
          }
          studentRecord = {
            ...studentRecord,
            externalMemberId: (parsed.externalMemberId as string | null) ?? null,
          }
          return jsonResponse(
            200,
            {
              data: { updated: true },
              meta: { requestId: '00000000-0000-4000-8000-000000000267' },
            },
            '00000000-0000-4000-8000-000000000267',
          )
        }
        throw new Error(`Unexpected fetch URL: ${method} ${url}`)
      },
    )

    const user = userEvent.setup()

    // 1. Check list view warnings
    const listView = render(<App initialEntries={['/students']} />)
    expect(
      await screen.findByText(/ada santri tanpa id anggota integrasi/i),
    ).toBeTruthy()
    expect(screen.getByText('ID Anggota Kosong')).toBeTruthy()
    listView.unmount()

    // 2. Check detail view warning & manual edit (409 conflict then success)
    render(<App initialEntries={[`/students/${STUDENT_ID}`]} />)
    expect(
      await screen.findByText(/id anggota integrasi belum diisi/i),
    ).toBeTruthy()

    const memberInput = await screen.findByLabelText(/id anggota eksternal/i)
    await user.type(memberInput, 'AGT-DUPLIKAT')
    await user.click(screen.getByRole('button', { name: /simpan id anggota/i }))

    expect(
      await screen.findByText(/gagal menyimpan id anggota/i),
    ).toBeTruthy()
    expect(
      screen.getByText(/id anggota tersebut sudah digunakan oleh santri lain/i),
    ).toBeTruthy()

    await user.clear(memberInput)
    await user.type(memberInput, 'AGT-2026-0099')
    await user.click(screen.getByRole('button', { name: /simpan id anggota/i }))

    expect(
      await screen.findByText(/id anggota integrasi diperbarui/i),
    ).toBeTruthy()
    expect(patchBodies[1]?.externalMemberId).toBe('AGT-2026-0099')
    await waitFor(() => {
      expect(
        screen.queryByText(/id anggota integrasi belum diisi/i),
      ).toBeNull()
    })
    expect(screen.getByText('AGT-2026-0099')).toBeTruthy()
  })
})
