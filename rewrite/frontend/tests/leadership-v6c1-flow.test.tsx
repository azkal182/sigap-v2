import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'

const REQ_ID = '00000000-0000-4000-8000-00000000c100'
const GROUP_ID = '00000000-0000-4000-8000-00000000c101'
const TERM_ID = '00000000-0000-4000-8000-00000000c102'
const STUDENT_ID = '00000000-0000-4000-8000-00000000c103'
const ASSIGN_ID = '00000000-0000-4000-8000-00000000c104'

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'X-Request-Id': REQ_ID },
  })
}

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
  vi.restoreAllMocks()
})

describe('App V6c-1 leadership groups, terms, and assignments flow', () => {
  it('renders leadership page, creates group and term, and assigns chairman', async () => {
    const groups = [
      {
        id: GROUP_ID,
        name: 'Keamanan Putra',
        description: 'Bidang keamanan',
        assignmentCount: 0,
        createdAt: '2026-12-09T01:00:00Z',
      },
    ]
    const terms = [
      {
        id: TERM_ID,
        name: '2026-2027',
        startDate: '2026-07-01',
        endDate: '2027-06-30',
        isCurrent: true,
        assignmentCount: 0,
        createdAt: '2026-12-09T01:00:00Z',
      },
    ]
    const assignments: Array<Record<string, unknown>> = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.pathname + input.search
            : input.url
      const method = init?.method ?? 'GET'

      if (url === '/api/v1/auth/me') {
        return jsonResponse({
          data: {
            user: {
              id: '00000000-0000-4000-8000-000000000001',
              username: 'admin_test',
              name: 'Admin Uji',
              role: {
                id: '00000000-0000-4000-8000-000000000101',
                name: 'ADMIN',
              },
            },
            csrfToken: 'csrf-v6c1',
          },
          meta: { requestId: REQ_ID },
        })
      }
      if (url === '/api/v1/access/me') {
        return jsonResponse({
          data: {
            permissions: [
              { id: '00000000-0000-4000-8000-000000008101', resource: 'leadership', action: 'view' },
              { id: '00000000-0000-4000-8000-000000008102', resource: 'leadership.list', action: 'view' },
              { id: '00000000-0000-4000-8000-000000008103', resource: 'leadership.list', action: 'create' },
              { id: '00000000-0000-4000-8000-000000008104', resource: 'leadership.list', action: 'update' },
              { id: '00000000-0000-4000-8000-000000008105', resource: 'leadership.list', action: 'delete' },
              { id: '00000000-0000-4000-8000-000000008106', resource: 'leadership.term', action: 'view' },
              { id: '00000000-0000-4000-8000-000000008107', resource: 'leadership.term', action: 'create' },
              { id: '00000000-0000-4000-8000-000000008108', resource: 'leadership.term', action: 'update' },
              { id: '00000000-0000-4000-8000-000000008109', resource: 'student', action: 'view' },
            ],
            groupScopes: ['PUTRA', 'PUTRI'],
            allDormitories: true,
            dormitories: [],
          },
          meta: { requestId: REQ_ID },
        })
      }
      if (url === '/api/v1/leadership/groups' && method === 'GET') {
        return jsonResponse({ data: groups, meta: { requestId: REQ_ID } })
      }
      if (url === '/api/v1/leadership/groups' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}'))
        const created = {
          id: '00000000-0000-4000-8000-00000000c199',
          name: body.name,
          description: body.description ?? null,
          assignmentCount: 0,
          createdAt: '2026-12-09T02:00:00Z',
        }
        groups.push(created)
        return jsonResponse({ data: created, meta: { requestId: REQ_ID } }, 201)
      }
      if (url === '/api/v1/leadership/terms' && method === 'GET') {
        return jsonResponse({ data: terms, meta: { requestId: REQ_ID } })
      }
      if (url.startsWith('/api/v1/leadership/assignments') && method === 'GET') {
        return jsonResponse({
          data: assignments,
          meta: {
            requestId: REQ_ID,
            pagination: {
              page: 1,
              limit: 50,
              total: assignments.length,
              totalPages: assignments.length ? 1 : 0,
            },
          },
        })
      }
      if (url.startsWith('/api/v1/students') && method === 'GET') {
        return jsonResponse({
          data: [
            {
              id: STUDENT_ID,
              nis: '2026001',
              name: 'Ahmad Pengurus',
              groupScope: 'PUTRA',
              status: 'ACTIVE',
              dormitory: null,
              class: null,
            },
          ],
          meta: {
            requestId: REQ_ID,
            pagination: { page: 1, limit: 20, total: 1, totalPages: 1 },
          },
        })
      }
      if (url === '/api/v1/leadership/assignments' && method === 'POST') {
        const body = JSON.parse(String(init?.body ?? '{}'))
        const created = {
          id: ASSIGN_ID,
          groupId: body.groupId,
          groupName: 'Keamanan Putra',
          termId: body.termId,
          termName: '2026-2027',
          studentId: body.studentId,
          studentNis: '2026001',
          studentName: 'Ahmad Pengurus',
          groupScope: 'PUTRA',
          dormitoryName: 'Asrama Putra',
          role: body.role,
          notes: body.notes ?? null,
          source: 'OPERATIONAL',
          createdAt: '2026-12-09T02:00:00Z',
        }
        assignments.push(created)
        return jsonResponse({ data: created, meta: { requestId: REQ_ID } }, 201)
      }
      return jsonResponse(
        {
          error: { code: 'NOT_FOUND', message: `Unhandled ${method} ${url}`, details: [] },
          meta: { requestId: REQ_ID },
        },
        404,
      )
    })

    const user = userEvent.setup()
    render(<App initialEntries={['/leadership']} />)

    expect(
      await screen.findByRole('heading', { name: /Kepengurusan Santri/i }),
    ).toBeTruthy()

    await user.click(
      await screen.findByRole('button', { name: /Cari Santri/i }),
    )
    await user.click(
      screen.getByRole('button', { name: /Simpan Penugasan Pengurus/i }),
    )
    expect(
      await screen.findByText(/Ahmad Pengurus berhasil ditetapkan/i),
    ).toBeTruthy()

    await user.click(
      screen.getByRole('tab', { name: /Bidang Kepengurusan/i }),
    )
    await user.type(
      await screen.findByLabelText(/Nama Bidang/i),
      'Pendidikan Putra',
    )
    await user.click(screen.getByRole('button', { name: /Tambah Bidang/i }))
    expect(
      await screen.findByText(/Pendidikan Putra" berhasil ditambahkan/i),
    ).toBeTruthy()
  })
})
