import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import { MyAccessProvider } from '@/features/access'
import { AuditEventDetailPage } from '@/features/audit'
import { AuthSessionProvider } from '@/features/auth'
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
  requestId = '00000000-0000-4000-8000-000000001000',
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
      meta: { requestId: '00000000-0000-4000-8000-000000001001' },
    },
    '00000000-0000-4000-8000-000000001001',
  )
}

const AUDITOR_USER_ID = '00000000-0000-4000-8000-000000000050'
const AUDITOR_ROLE_ID = '00000000-0000-4000-8000-000000000150'
const PERM_AUDIT_VIEW_ID = '00000000-0000-4000-8000-000000000750'
const TARGET_USER_ID = '00000000-0000-4000-8000-000000000850'
const EVENT_1_ID = '00000000-0000-4000-8000-000000001101'
const EVENT_2_ID = '00000000-0000-4000-8000-000000001102'

function auditorSessionResponse() {
  return jsonResponse(
    200,
    {
      data: {
        user: {
          id: AUDITOR_USER_ID,
          username: 'auditor-penuh',
          name: 'Auditor Penuh',
          role: { id: AUDITOR_ROLE_ID, name: 'AUDITOR' },
        },
        csrfToken: 'csrf-v0e-audit',
      },
      meta: { requestId: '00000000-0000-4000-8000-000000001002' },
    },
    '00000000-0000-4000-8000-000000001002',
  )
}

function fullAuditorAccessResponse() {
  return jsonResponse(
    200,
    {
      data: {
        permissions: [
          { id: PERM_AUDIT_VIEW_ID, resource: 'audit', action: 'view' },
        ],
        groupScopes: ['PUTRA', 'PUTRI'],
        dormitories: [
          {
            id: '00000000-0000-4000-8000-000000000350',
            name: 'Asrama Al-Faruq',
            groupScope: 'PUTRA',
          },
          {
            id: '00000000-0000-4000-8000-000000000351',
            name: 'Asrama Khadijah',
            groupScope: 'PUTRI',
          },
        ],
      },
      meta: { requestId: '00000000-0000-4000-8000-000000001003' },
    },
    '00000000-0000-4000-8000-000000001003',
  )
}

describe('App V0e audit activity exploration flows', () => {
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

  it('navigates via Sidebar to Audit Aktivitas, validates filters with Zod, handles clean loading on pagination, filters/resets, and opens event detail', async () => {
    const page2Deferred = createDeferred<Response>()
    const requestedUrls: string[] = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input)
        requestedUrls.push(url)

        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return auditorSessionResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return fullAuditorAccessResponse()
        }
        if (url.includes('/api/v1/audit-events?')) {
          const parsed = new URL(url, 'http://127.0.0.1:5173')
          const page = Number(parsed.searchParams.get('page') ?? '1')
          const action = parsed.searchParams.get('action') ?? ''
          const outcome = parsed.searchParams.get('outcome') ?? ''

          if (action === 'user.access' && outcome === 'denied') {
            return jsonResponse(
              200,
              {
                data: [],
                meta: {
                  requestId: '00000000-0000-4000-8000-000000001012',
                  pagination: { page: 1, limit: 25, total: 0, totalPages: 0 },
                },
              },
              '00000000-0000-4000-8000-000000001012',
            )
          }

          if (page === 2) {
            return page2Deferred.promise
          }

          return jsonResponse(
            200,
            {
              data: [
                {
                  id: EVENT_1_ID,
                  occurredAt: '2026-12-03T02:00:00.000000Z',
                  actorId: AUDITOR_USER_ID,
                  requestId: '00000000-0000-4000-8000-000000001201',
                  source: 'access',
                  action: 'user.access',
                  outcome: 'success',
                  targetId: TARGET_USER_ID,
                },
              ],
              meta: {
                requestId: '00000000-0000-4000-8000-000000001010',
                pagination: { page: 1, limit: 25, total: 26, totalPages: 2 },
              },
            },
            '00000000-0000-4000-8000-000000001010',
          )
        }
        if (url.endsWith(`/api/v1/audit-events/${EVENT_2_ID}`)) {
          return jsonResponse(
            200,
            {
              data: {
                id: EVENT_2_ID,
                occurredAt: '2026-12-03T01:30:00.000000Z',
                actorId: null,
                requestId: '00000000-0000-4000-8000-000000001202',
                source: 'identity',
                action: 'login',
                outcome: 'denied',
                targetId: null,
              },
              meta: { requestId: '00000000-0000-4000-8000-000000001013' },
            },
            '00000000-0000-4000-8000-000000001013',
          )
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      },
    )

    const user = userEvent.setup()
    render(<App initialEntries={['/']} />)

    const auditNavLink = await screen.findByRole('link', {
      name: /audit aktivitas/i,
    })
    await user.click(auditNavLink)

    const listSection = await screen.findByRole('region', {
      name: /daftar audit aktivitas/i,
    })
    await waitFor(() => {
      expect(within(listSection).getByText('user.access')).toBeTruthy()
    })
    expect(within(listSection).getByText('26 Event')).toBeTruthy()
    expect(
      within(listSection).getByText(
        'ID permintaan: 00000000-0000-4000-8000-000000001010',
      ),
    ).toBeTruthy()

    // Test Zod client validation: invalid action & invalid UUID & inverted dates
    const actionInput = within(listSection).getByLabelText(/^aksi$/i)
    const actorInput = within(listSection).getByLabelText(/id aktor/i)
    const fromInput = within(listSection).getByLabelText(/dari \(wib\)/i)
    const toInput = within(listSection).getByLabelText(/sampai \(wib\)/i)

    await user.type(actionInput, 'INVALID ACTION!')
    await user.type(actorInput, 'bukan-uuid')
    await user.type(fromInput, '2026-12-05')
    await user.type(toInput, '2026-12-01')
    await user.click(
      within(listSection).getByRole('button', { name: /terapkan/i }),
    )

    await waitFor(() => {
      expect(
        within(listSection).getByText(/huruf kecil a–z/i),
      ).toBeTruthy()
    })
    expect(
      within(listSection).getByText(/id aktor harus berupa uuid/i),
    ).toBeTruthy()
    expect(
      within(listSection).getByText(/tidak boleh lebih awal/i),
    ).toBeTruthy()

    // Fix filters and submit -> hits API with exact params and shows empty state
    await user.clear(actionInput)
    await user.type(actionInput, 'user.access')
    await user.clear(actorInput)
    await user.type(actorInput, AUDITOR_USER_ID)
    await user.clear(fromInput)
    await user.type(fromInput, '2026-12-01')
    await user.clear(toInput)
    await user.type(toInput, '2026-12-03')
    await user.click(within(listSection).getByLabelText(/^hasil$/i))
    await user.click(await screen.findByRole('option', { name: /^ditolak$/i }))
    await user.click(
      within(listSection).getByRole('button', { name: /terapkan/i }),
    )

    await waitFor(() => {
      expect(
        within(listSection).getByText('Tidak ada event audit yang ditemukan'),
      ).toBeTruthy()
    })
    expect(
      requestedUrls.some(
        (u) =>
          u.includes('action=user.access') &&
          u.includes('outcome=denied') &&
          u.includes(`actorId=${AUDITOR_USER_ID}`) &&
          u.includes('from=2026-12-01') &&
          u.includes('to=2026-12-03'),
      ),
    ).toBe(true)

    // Reset filters
    await user.click(
      within(listSection).getByRole('button', {
        name: /tampilkan semua event/i,
      }),
    )
    await waitFor(() => {
      expect(within(listSection).getByText('user.access')).toBeTruthy()
    })

    // Pagination page 1 -> page 2 must clear stale rows & metadata while pending
    await user.click(
      within(listSection).getByRole('button', { name: /berikutnya/i }),
    )
    expect(within(listSection).getByText('Memuat catatan audit…')).toBeTruthy()
    expect(within(listSection).getByText('Memuat halaman 2…')).toBeTruthy()
    expect(within(listSection).queryByText('user.access')).toBeNull()
    expect(within(listSection).queryByText('26 Event')).toBeNull()
    expect(
      within(listSection).queryByText(
        'ID permintaan: 00000000-0000-4000-8000-000000001010',
      ),
    ).toBeNull()

    page2Deferred.resolve(
      jsonResponse(
        200,
        {
          data: [
            {
              id: EVENT_2_ID,
              occurredAt: '2026-12-03T01:30:00.000000Z',
              actorId: null,
              requestId: '00000000-0000-4000-8000-000000001202',
              source: 'identity',
              action: 'login',
              outcome: 'denied',
              targetId: null,
            },
          ],
          meta: {
            requestId: '00000000-0000-4000-8000-000000001011',
            pagination: { page: 2, limit: 25, total: 26, totalPages: 2 },
          },
        },
        '00000000-0000-4000-8000-000000001011',
      ),
    )

    await waitFor(() => {
      expect(within(listSection).getByText('login')).toBeTruthy()
    })
    expect(within(listSection).getByText('Anonim')).toBeTruthy()

    // Click Detail link -> opens /admin/audit-events/:id
    await user.click(within(listSection).getByRole('link', { name: /detail/i }))

    const detailSection = await screen.findByRole('region', {
      name: /detail event audit aktivitas/i,
    })
    await waitFor(() => {
      expect(within(detailSection).getByText(EVENT_2_ID)).toBeTruthy()
    })
    expect(
      within(detailSection).getByText('00000000-0000-4000-8000-000000001202'),
    ).toBeTruthy()
    expect(
      within(detailSection).getByText('Anonim / tidak diketahui'),
    ).toBeTruthy()
    expect(
      within(detailSection).getByText(
        'ID permintaan pembacaan: 00000000-0000-4000-8000-000000001013',
      ),
    ).toBeTruthy()
  })

  it('hides audit menu for partial group scope, displays 403/404/503+retry errors, and clears stale detail on ID switch', async () => {
    const secondDetailDeferred = createDeferred<Response>()
    let listCalls = 0

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return auditorSessionResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          // Has audit:view but ONLY PUTRA (missing PUTRI)
          return jsonResponse(
            200,
            {
              data: {
                permissions: [
                  { id: PERM_AUDIT_VIEW_ID, resource: 'audit', action: 'view' },
                ],
                groupScopes: ['PUTRA'],
                dormitories: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000001020' },
            },
            '00000000-0000-4000-8000-000000001020',
          )
        }
        if (url.includes('/api/v1/audit-events?')) {
          listCalls += 1
          if (listCalls === 1) {
            return jsonResponse(
              403,
              {
                error: {
                  code: 'FORBIDDEN',
                  message: 'Permintaan tidak dapat diproses.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000001021' },
              },
              '00000000-0000-4000-8000-000000001021',
            )
          }
          if (listCalls === 2) {
            return jsonResponse(
              503,
              {
                error: {
                  code: 'SERVICE_UNAVAILABLE',
                  message: 'Permintaan tidak dapat diproses.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000001022' },
              },
              '00000000-0000-4000-8000-000000001022',
            )
          }
          return jsonResponse(
            200,
            {
              data: [],
              meta: {
                requestId: '00000000-0000-4000-8000-000000001023',
                pagination: { page: 1, limit: 25, total: 0, totalPages: 0 },
              },
            },
            '00000000-0000-4000-8000-000000001023',
          )
        }
        if (url.endsWith(`/api/v1/audit-events/${EVENT_1_ID}`)) {
          return jsonResponse(
            200,
            {
              data: {
                id: EVENT_1_ID,
                occurredAt: '2026-12-03T02:00:00.000000Z',
                actorId: AUDITOR_USER_ID,
                requestId: '00000000-0000-4000-8000-000000001201',
                source: 'audit',
                action: 'audit.list',
                outcome: 'success',
                targetId: null,
              },
              meta: { requestId: '00000000-0000-4000-8000-000000001024' },
            },
            '00000000-0000-4000-8000-000000001024',
          )
        }
        if (url.endsWith(`/api/v1/audit-events/${EVENT_2_ID}`)) {
          return secondDetailDeferred.promise
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      },
    )

    // 1. Partial group scope hides Sidebar link & direct route shows 403 FORBIDDEN
    const { unmount } = render(<App initialEntries={['/admin/audit-events']} />)
    await waitFor(() => {
      expect(screen.getByText('Akses Audit Aktivitas Ditolak')).toBeTruthy()
    })
    expect(
      screen.getByText('ID permintaan: 00000000-0000-4000-8000-000000001021'),
    ).toBeTruthy()
    expect(screen.queryByRole('link', { name: /audit aktivitas/i })).toBeNull()
    unmount()

    // 2. 503 error on list + retry recovery
    const user = userEvent.setup()
    const listView = render(<App initialEntries={['/admin/audit-events']} />)
    await waitFor(() => {
      expect(screen.getByText('Gagal Memuat Catatan Audit')).toBeTruthy()
    })
    expect(
      screen.getByText('ID permintaan: 00000000-0000-4000-8000-000000001022'),
    ).toBeTruthy()
    await user.click(screen.getByRole('button', { name: /muat ulang/i }))
    await waitFor(() => {
      expect(
        screen.getByText('Tidak ada event audit yang ditemukan'),
      ).toBeTruthy()
    })
    listView.unmount()

    // 3. Stale detail clearing when switching event ID + 404 NOT_FOUND
    function AuditDetailSwitcher() {
      const navigate = useNavigate()
      return (
        <div>
          <button
            type="button"
            onClick={() => void navigate(`/admin/audit-events/${EVENT_2_ID}`)}
          >
            Buka Event 2
          </button>
          <Routes>
            <Route
              path="/admin/audit-events/:id"
              element={<AuditEventDetailPage />}
            />
          </Routes>
        </div>
      )
    }

    render(
      <MemoryRouter initialEntries={[`/admin/audit-events/${EVENT_1_ID}`]}>
        <AuthSessionProvider>
          <MyAccessProvider>
            <AuditDetailSwitcher />
          </MyAccessProvider>
        </AuthSessionProvider>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(screen.getByText('audit.list')).toBeTruthy()
    })

    await user.click(screen.getByRole('button', { name: 'Buka Event 2' }))
    expect(screen.getByText('Memuat detail event audit…')).toBeTruthy()
    expect(screen.queryByText('audit.list')).toBeNull()
    expect(screen.queryByText(EVENT_1_ID)).toBeNull()

    secondDetailDeferred.resolve(
      jsonResponse(
        404,
        {
          error: {
            code: 'NOT_FOUND',
            message: 'Permintaan tidak dapat diproses.',
            details: [],
          },
          meta: { requestId: '00000000-0000-4000-8000-000000001025' },
        },
        '00000000-0000-4000-8000-000000001025',
      ),
    )

    await waitFor(() => {
      expect(screen.getByText('Event Audit Tidak Ditemukan')).toBeTruthy()
    })
    expect(
      screen.getByText('ID permintaan: 00000000-0000-4000-8000-000000001025'),
    ).toBeTruthy()
  })
})
