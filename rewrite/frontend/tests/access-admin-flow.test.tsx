import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import { MyAccessProvider } from '@/features/access'
import { UserDetailPage } from '@/features/access/pages/UserDetailPage'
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
  requestId = '00000000-0000-4000-8000-000000000900',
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
      meta: { requestId: '00000000-0000-4000-8000-000000000901' },
    },
    '00000000-0000-4000-8000-000000000901',
  )
}

const ADMIN_USER_ID = '00000000-0000-4000-8000-000000000010'
const ADMIN_ROLE_ID = '00000000-0000-4000-8000-000000000110'
const PENGAJAR_ROLE_ID = '00000000-0000-4000-8000-000000000111'
const LEGACY_LOCKED_ROLE_ID = '00000000-0000-4000-8000-000000000112'
const NEW_ROLE_ID = '00000000-0000-4000-8000-000000000119'

const DORM_PUTRA_ID = '00000000-0000-4000-8000-000000000310'
const DORM_PUTRI_ID = '00000000-0000-4000-8000-000000000311'

const PERM_STUDENT_VIEW_ID = '00000000-0000-4000-8000-000000000710'
const PERM_USER_VIEW_ID = '00000000-0000-4000-8000-000000000711'
const PERM_USER_ADD_ID = '00000000-0000-4000-8000-000000000712'
const PERM_USER_EDIT_ID = '00000000-0000-4000-8000-000000000713'
const PERM_USER_DELETE_ID = '00000000-0000-4000-8000-000000000714'
const PERM_ROLE_VIEW_ID = '00000000-0000-4000-8000-000000000715'
const PERM_ROLE_ADD_ID = '00000000-0000-4000-8000-000000000716'
const PERM_ROLE_EDIT_ID = '00000000-0000-4000-8000-000000000717'
const PERM_ROLE_DELETE_ID = '00000000-0000-4000-8000-000000000718'

const FULL_ADMIN_PERMISSIONS = [
  { id: PERM_STUDENT_VIEW_ID, resource: 'student', action: 'view' },
  { id: PERM_USER_VIEW_ID, resource: 'user', action: 'view' },
  { id: PERM_USER_ADD_ID, resource: 'user', action: 'add' },
  { id: PERM_USER_EDIT_ID, resource: 'user', action: 'edit' },
  { id: PERM_USER_DELETE_ID, resource: 'user', action: 'delete' },
  { id: PERM_ROLE_VIEW_ID, resource: 'role', action: 'view' },
  { id: PERM_ROLE_ADD_ID, resource: 'role', action: 'add' },
  { id: PERM_ROLE_EDIT_ID, resource: 'role', action: 'edit' },
  { id: PERM_ROLE_DELETE_ID, resource: 'role', action: 'delete' },
]

const ADMIN_DORMITORIES = [
  { id: DORM_PUTRA_ID, name: 'Asrama Al-Faruq', groupScope: 'PUTRA' as const },
  { id: DORM_PUTRI_ID, name: 'Asrama Khadijah', groupScope: 'PUTRI' as const },
]

function adminSessionResponse() {
  return jsonResponse(
    200,
    {
      data: {
        user: {
          id: ADMIN_USER_ID,
          username: 'admin-utama',
          name: 'Admin Utama',
          role: { id: ADMIN_ROLE_ID, name: 'ADMIN' },
        },
        csrfToken: 'csrf-v0a-admin',
      },
      meta: { requestId: '00000000-0000-4000-8000-000000000902' },
    },
    '00000000-0000-4000-8000-000000000902',
  )
}

function adminAccessMeResponse() {
  return jsonResponse(
    200,
    {
      data: {
        allDormitories: true,
        permissions: FULL_ADMIN_PERMISSIONS,
        groupScopes: ['PUTRA', 'PUTRI'],
        dormitories: ADMIN_DORMITORIES,
      },
      meta: { requestId: '00000000-0000-4000-8000-000000000903' },
    },
    '00000000-0000-4000-8000-000000000903',
  )
}

describe('App V0a account and role administration flows', () => {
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

  it('supports Sidebar navigation to Users, clean loading on pagination, create user (with 409 conflict & CSRF), profile update, activate/deactivate, password reset, and access assignment', async () => {
    const TARGET_USER_ID = '00000000-0000-4000-8000-000000000801'
    const page2Deferred = createDeferred<Response>()

    let targetState = {
      id: TARGET_USER_ID,
      username: 'ustadz-baru',
      name: 'Ustadz Baru',
      enabled: false,
      role: { id: PENGAJAR_ROLE_ID, name: 'PENGAJAR' },
      groupScopes: ['PUTRA'] as Array<'PUTRA' | 'PUTRI'>,
      dormitoryIds: [DORM_PUTRA_ID],
      permissionIds: [PERM_STUDENT_VIEW_ID],
      directDormitoryIds: [DORM_PUTRA_ID],
      permissionOverrides: [] as Array<{
        permissionId: string
        allow: boolean
      }>,
    }

    let createAttempts = 0
    const capturedCreateBodies: Array<Record<string, unknown>> = []
    let capturedCreateCsrf: string | null = null
    const capturedPatchBodies: Array<Record<string, unknown>> = []
    const capturedResetBodies: Array<Record<string, unknown>> = []
    const capturedAccessBodies: Array<Record<string, unknown>> = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'
        const headers = new Headers(init?.headers)

        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return adminSessionResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return adminAccessMeResponse()
        }
        if (url.endsWith('/api/v1/admin/catalog/roles')) {
          return jsonResponse(
            200,
            {
              data: [
                { id: PENGAJAR_ROLE_ID, name: 'PENGAJAR' },
                { id: ADMIN_ROLE_ID, name: 'ADMIN' },
              ],
              meta: { requestId: '00000000-0000-4000-8000-000000000910' },
            },
            '00000000-0000-4000-8000-000000000910',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/permissions')) {
          return jsonResponse(
            200,
            {
              data: FULL_ADMIN_PERMISSIONS,
              meta: { requestId: '00000000-0000-4000-8000-000000000911' },
            },
            '00000000-0000-4000-8000-000000000911',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/dormitories')) {
          return jsonResponse(
            200,
            {
              data: ADMIN_DORMITORIES,
              meta: { requestId: '00000000-0000-4000-8000-000000000912' },
            },
            '00000000-0000-4000-8000-000000000912',
          )
        }
        if (url.includes('/api/v1/users?') && method === 'GET') {
          const parsed = new URL(url, 'http://127.0.0.1:5173')
          const page = Number(parsed.searchParams.get('page') ?? '1')
          if (page === 2) {
            return page2Deferred.promise
          }
          return jsonResponse(
            200,
            {
              data: [
                {
                  id: ADMIN_USER_ID,
                  username: 'admin-utama',
                  name: 'Admin Utama',
                  enabled: true,
                  role: { id: ADMIN_ROLE_ID, name: 'ADMIN' },
                },
              ],
              meta: {
                requestId: '00000000-0000-4000-8000-000000000913',
                pagination: { page: 1, limit: 25, total: 26, totalPages: 2 },
              },
            },
            '00000000-0000-4000-8000-000000000913',
          )
        }
        if (url.endsWith('/api/v1/users') && method === 'POST') {
          createAttempts += 1
          capturedCreateCsrf = headers.get('x-csrf-token')
          capturedCreateBodies.push(
            JSON.parse(String(init?.body)) as Record<string, unknown>,
          )
          if (createAttempts === 1) {
            return jsonResponse(
              409,
              {
                error: {
                  code: 'CONFLICT',
                  message: 'Data bertabrakan dengan data yang ada.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000000914' },
              },
              '00000000-0000-4000-8000-000000000914',
            )
          }
          return jsonResponse(
            201,
            {
              data: { id: TARGET_USER_ID },
              meta: { requestId: '00000000-0000-4000-8000-000000000915' },
            },
            '00000000-0000-4000-8000-000000000915',
          )
        }
        if (url.endsWith(`/api/v1/users/${TARGET_USER_ID}`) && method === 'GET') {
          return jsonResponse(
            200,
            {
              data: targetState,
              meta: { requestId: '00000000-0000-4000-8000-000000000916' },
            },
            '00000000-0000-4000-8000-000000000916',
          )
        }
        if (
          url.endsWith(`/api/v1/users/${TARGET_USER_ID}`) &&
          method === 'PATCH'
        ) {
          const patch = JSON.parse(String(init?.body)) as Record<
            string,
            unknown
          >
          capturedPatchBodies.push(patch)
          if (typeof patch.name === 'string') {
            targetState = { ...targetState, name: patch.name }
          }
          if (typeof patch.enabled === 'boolean') {
            targetState = { ...targetState, enabled: patch.enabled }
          }
          return jsonResponse(
            200,
            {
              data: { updated: true },
              meta: { requestId: '00000000-0000-4000-8000-000000000917' },
            },
            '00000000-0000-4000-8000-000000000917',
          )
        }
        if (
          url.endsWith(`/api/v1/users/${TARGET_USER_ID}/reset-password`) &&
          method === 'POST'
        ) {
          capturedResetBodies.push(
            JSON.parse(String(init?.body)) as Record<string, unknown>,
          )
          return jsonResponse(
            200,
            {
              data: { changed: true },
              meta: { requestId: '00000000-0000-4000-8000-000000000918' },
            },
            '00000000-0000-4000-8000-000000000918',
          )
        }
        if (
          url.endsWith(`/api/v1/users/${TARGET_USER_ID}/access`) &&
          method === 'PUT'
        ) {
          capturedAccessBodies.push(
            JSON.parse(String(init?.body)) as Record<string, unknown>,
          )
          targetState = {
            ...targetState,
            groupScopes: ['PUTRA', 'PUTRI'],
            directDormitoryIds: [DORM_PUTRA_ID, DORM_PUTRI_ID],
            dormitoryIds: [DORM_PUTRA_ID, DORM_PUTRI_ID],
          }
          return jsonResponse(
            200,
            {
              data: { updated: true },
              meta: { requestId: '00000000-0000-4000-8000-000000000919' },
            },
            '00000000-0000-4000-8000-000000000919',
          )
        }
        throw new Error(`Unexpected fetch URL: ${method} ${url}`)
      },
    )

    const user = userEvent.setup()
    render(<App initialEntries={['/']} />)

    // Navigate via Sidebar "Manajemen Akun"
    const usersNavLink = await screen.findByRole('link', {
      name: /manajemen akun/i,
    })
    await user.click(usersNavLink)

    const listSection = await screen.findByRole('region', {
      name: /daftar akun operasional/i,
    })
    await waitFor(() => {
      expect(within(listSection).getByText('@admin-utama')).toBeTruthy()
    })
    expect(within(listSection).getByText('26 Akun')).toBeTruthy()

    // Click page 2 — must immediately clear stale rows & metadata while loading
    await user.click(
      within(listSection).getByRole('button', { name: /berikutnya/i }),
    )
    expect(within(listSection).getByText('Memuat daftar akun…')).toBeTruthy()
    expect(within(listSection).getByText('Memuat halaman 2…')).toBeTruthy()
    expect(within(listSection).queryByText('@admin-utama')).toBeNull()
    expect(within(listSection).queryByText('26 Akun')).toBeNull()

    page2Deferred.resolve(
      jsonResponse(
        200,
        {
          data: [
            {
              id: TARGET_USER_ID,
              username: 'ustadz-baru',
              name: 'Ustadz Baru',
              enabled: false,
              role: { id: PENGAJAR_ROLE_ID, name: 'PENGAJAR' },
            },
          ],
          meta: {
            requestId: '00000000-0000-4000-8000-000000000920',
            pagination: { page: 2, limit: 25, total: 26, totalPages: 2 },
          },
        },
        '00000000-0000-4000-8000-000000000920',
      ),
    )

    await waitFor(() => {
      expect(within(listSection).getByText('@ustadz-baru')).toBeTruthy()
    })

    // Click "Buat Akun"
    await user.click(
      within(listSection).getByRole('link', { name: /buat akun/i }),
    )

    const nameInput = await screen.findByLabelText(/nama lengkap/i)
    await user.type(nameInput, 'Ustadz Baru')
    await user.type(screen.getByLabelText(/^username$/i), 'ustadz-baru')
    await user.type(screen.getByLabelText(/password awal/i), 'rahasia-uji-123')
    await user.click(screen.getByRole('checkbox', { name: /^putra$/i }))

    // First submit returns 409 CONFLICT
    await user.click(screen.getByRole('button', { name: /simpan akun baru/i }))
    await waitFor(() => {
      expect(
        screen.getByText(/username sudah digunakan oleh akun lain/i),
      ).toBeTruthy()
    })
    expect(
      screen.getByText('ID permintaan: 00000000-0000-4000-8000-000000000914'),
    ).toBeTruthy()

    // Second submit succeeds (201) with default enabled=false and CSRF token
    await user.click(screen.getByRole('button', { name: /simpan akun baru/i }))
    await waitFor(() => {
      expect(screen.getByText('Akun Baru Berhasil Dibuat')).toBeTruthy()
    })
    expect(capturedCreateCsrf).toBe('csrf-v0a-admin')
    expect(capturedCreateBodies.at(-1)?.enabled).toBe(false)

    // Activate account (PATCH { enabled: true })
    const activateBtn = await screen.findByRole('button', {
      name: /aktifkan akun/i,
    })
    await user.click(activateBtn)
    await waitFor(() => {
      expect(screen.getByText('Akun Diaktifkan')).toBeTruthy()
    })
    expect(capturedPatchBodies[0]).toEqual({ enabled: true })

    // Deactivate account requires confirmation step (PATCH { enabled: false })
    const deactivateBtn = await screen.findByRole('button', {
      name: /nonaktifkan akun/i,
    })
    await user.click(deactivateBtn)
    expect(screen.getByText('Konfirmasi Penonaktifan Akun')).toBeTruthy()
    await user.click(
      screen.getByRole('button', { name: /ya, nonaktifkan & cabut sesi/i }),
    )
    await waitFor(() => {
      expect(screen.getByText('Akun Dinonaktifkan')).toBeTruthy()
    })
    expect(capturedPatchBodies[1]).toEqual({ enabled: false })

    // Reset password with confirmation
    await user.type(
      screen.getByLabelText(/^password baru$/i),
      'password-reset-99',
    )
    await user.type(
      screen.getByLabelText(/konfirmasi password baru/i),
      'password-reset-99',
    )
    await user.click(
      screen.getByRole('checkbox', {
        name: /reset password ini akan segera mencabut/i,
      }),
    )
    await user.click(
      screen.getByRole('button', { name: /tetapkan password baru/i }),
    )
    await waitFor(() => {
      expect(screen.getByText('Password Berhasil Direset')).toBeTruthy()
    })
    expect(capturedResetBodies.at(-1)).toEqual({
      newPassword: 'password-reset-99',
    })

    // Update access (add PUTRI group + confirm session revocation)
    await user.click(screen.getByRole('checkbox', { name: /^putri$/i }))
    await user.click(
      screen.getByRole('checkbox', {
        name: /mengganti seluruh role, kelompok/i,
      }),
    )
    await user.click(
      screen.getByRole('button', { name: /simpan perubahan akses/i }),
    )
    await waitFor(() => {
      expect(screen.getByText('Hak Akses & Cakupan Diperbarui')).toBeTruthy()
    })
    expect(capturedAccessBodies.at(-1)?.roleId).toBe(PENGAJAR_ROLE_ID)
    expect(capturedAccessBodies.at(-1)?.groups).toEqual(['PUTRA', 'PUTRI'])
    expect(capturedAccessBodies.at(-1)?.allDormitories).toBe(false)
  })

  it('supports Role list, create without dormitories, edit with revocation confirmation, delete, and read-only guards for protected legacy roles and own role', async () => {
    let savedRole = {
      id: NEW_ROLE_ID,
      name: 'KOORDINATOR_PUTRA',
      editable: true,
      permissionIds: [PERM_STUDENT_VIEW_ID],
      dormitoryIds: [] as string[],
    }

    const capturedCreatePayloads: Array<Record<string, unknown>> = []
    const capturedUpdatePayloads: Array<Record<string, unknown>> = []
    let deletedRoleId: string | null = null

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return adminSessionResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return adminAccessMeResponse()
        }
        if (url.endsWith('/api/v1/admin/catalog/roles')) {
          return jsonResponse(
            200,
            {
              data: [
                { id: ADMIN_ROLE_ID, name: 'ADMIN' },
                { id: LEGACY_LOCKED_ROLE_ID, name: 'LEGACY_PROTECTED' },
              ],
              meta: { requestId: '00000000-0000-4000-8000-000000000930' },
            },
            '00000000-0000-4000-8000-000000000930',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/permissions')) {
          return jsonResponse(
            200,
            {
              data: FULL_ADMIN_PERMISSIONS,
              meta: { requestId: '00000000-0000-4000-8000-000000000931' },
            },
            '00000000-0000-4000-8000-000000000931',
          )
        }
        if (url.endsWith('/api/v1/roles') && method === 'POST') {
          capturedCreatePayloads.push(
            JSON.parse(String(init?.body)) as Record<string, unknown>,
          )
          return jsonResponse(
            201,
            {
              data: { id: NEW_ROLE_ID },
              meta: { requestId: '00000000-0000-4000-8000-000000000933' },
            },
            '00000000-0000-4000-8000-000000000933',
          )
        }
        if (url.endsWith(`/api/v1/roles/${NEW_ROLE_ID}`) && method === 'GET') {
          return jsonResponse(
            200,
            {
              data: savedRole,
              meta: { requestId: '00000000-0000-4000-8000-000000000934' },
            },
            '00000000-0000-4000-8000-000000000934',
          )
        }
        if (url.endsWith(`/api/v1/roles/${NEW_ROLE_ID}`) && method === 'PUT') {
          const payload = JSON.parse(String(init?.body)) as Record<
            string,
            unknown
          >
          capturedUpdatePayloads.push(payload)
          savedRole = {
            ...savedRole,
            name: String(payload.name),
          }
          return jsonResponse(
            200,
            {
              data: { id: NEW_ROLE_ID },
              meta: { requestId: '00000000-0000-4000-8000-000000000935' },
            },
            '00000000-0000-4000-8000-000000000935',
          )
        }
        if (
          url.endsWith(`/api/v1/roles/${NEW_ROLE_ID}`) &&
          method === 'DELETE'
        ) {
          deletedRoleId = NEW_ROLE_ID
          return jsonResponse(
            200,
            {
              data: { deleted: true },
              meta: { requestId: '00000000-0000-4000-8000-000000000936' },
            },
            '00000000-0000-4000-8000-000000000936',
          )
        }
        if (
          url.endsWith(`/api/v1/roles/${LEGACY_LOCKED_ROLE_ID}`) &&
          method === 'GET'
        ) {
          return jsonResponse(
            200,
            {
              data: {
                id: LEGACY_LOCKED_ROLE_ID,
                name: 'LEGACY_PROTECTED',
                editable: false,
                permissionIds: [],
                dormitoryIds: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000937' },
            },
            '00000000-0000-4000-8000-000000000937',
          )
        }
        throw new Error(`Unexpected fetch URL: ${method} ${url}`)
      },
    )

    const user = userEvent.setup()
    const { unmount } = render(<App initialEntries={['/admin/roles']} />)

    const rolesSection = await screen.findByRole('region', {
      name: /daftar role operasional/i,
    })
    await waitFor(() => {
      expect(within(rolesSection).getByText('LEGACY_PROTECTED')).toBeTruthy()
    })

    // Create new role — must NOT show dormitory controls or send dormitoryIds
    await user.click(
      within(rolesSection).getByRole('link', { name: /buat role/i }),
    )
    const roleNameInput = await screen.findByLabelText(/^nama role$/i)
    expect(screen.queryByText(/cakupan asrama role/i)).toBeNull()
    await user.type(roleNameInput, 'KOORDINATOR_PUTRA')
    await user.click(screen.getByRole('checkbox', { name: 'student:view' }))
    await user.click(screen.getByRole('button', { name: /buat role baru/i }))

    await waitFor(() => {
      expect(screen.getByText('Role Baru Berhasil Dibuat')).toBeTruthy()
    })
    expect(capturedCreatePayloads.at(-1)).toEqual({
      name: 'KOORDINATOR_PUTRA',
      permissionIds: [PERM_STUDENT_VIEW_ID],
    })

    // Edit role with revocation confirmation — must NOT send dormitoryIds
    const editNameInput = await screen.findByLabelText(/nama role/i)
    expect(screen.queryByText(/cakupan asrama role/i)).toBeNull()
    await user.clear(editNameInput)
    await user.type(editNameInput, 'KOORDINATOR_PUTRA_V2')
    await user.click(
      screen.getByRole('checkbox', {
        name: /mencabut sesi seluruh akun yang menggunakan role/i,
      }),
    )
    await user.click(
      screen.getByRole('button', { name: /simpan perubahan role/i }),
    )
    await waitFor(() => {
      expect(screen.getByText('Perubahan Role Tersimpan')).toBeTruthy()
    })
    expect(capturedUpdatePayloads.at(-1)).toEqual({
      name: 'KOORDINATOR_PUTRA_V2',
      permissionIds: [PERM_STUDENT_VIEW_ID],
    })

    // Delete role with confirmation
    await user.click(screen.getByRole('button', { name: /hapus role/i }))
    expect(screen.getByText('Konfirmasi Penghapusan Role')).toBeTruthy()
    await user.click(
      screen.getByRole('button', { name: /ya, hapus role ini/i }),
    )
    await waitFor(() => {
      expect(screen.getByText('Role Dihapus')).toBeTruthy()
    })
    expect(deletedRoleId).toBe(NEW_ROLE_ID)

    unmount()

    // Protected legacy role (editable: false) must be read-only
    render(<App initialEntries={[`/admin/roles/${LEGACY_LOCKED_ROLE_ID}`]} />)
    await waitFor(() => {
      expect(
        screen.getByText('Role Legacy Dilindungi (Read-Only)'),
      ).toBeTruthy()
    })
    expect(
      screen
        .getByRole('button', { name: /simpan perubahan role/i })
        .hasAttribute('disabled'),
    ).toBe(true)
    expect(screen.queryByRole('button', { name: /hapus role/i })).toBeNull()
  })

  it('enforces 403/404 responses, hides admin nav when lacking permissions, blocks self-access edits, and clears stale user detail while switching IDs', async () => {
    const secondUserDeferred = createDeferred<Response>()

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return adminSessionResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return jsonResponse(
            200,
            {
              data: {
                permissions: [
                  {
                    id: PERM_STUDENT_VIEW_ID,
                    resource: 'student',
                    action: 'view',
                  },
                ],
                groupScopes: ['PUTRA'],
                dormitories: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000940' },
            },
            '00000000-0000-4000-8000-000000000940',
          )
        }
        if (url.includes('/api/v1/users?')) {
          return jsonResponse(
            403,
            {
              error: {
                code: 'FORBIDDEN',
                message: 'Permintaan ditolak.',
                details: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000941' },
            },
            '00000000-0000-4000-8000-000000000941',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/roles')) {
          return jsonResponse(
            200,
            { data: [], meta: { requestId: '00000000-0000-4000-8000-000000000942' } },
            '00000000-0000-4000-8000-000000000942',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/permissions')) {
          return jsonResponse(
            200,
            { data: [], meta: { requestId: '00000000-0000-4000-8000-000000000943' } },
            '00000000-0000-4000-8000-000000000943',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/dormitories')) {
          return jsonResponse(
            200,
            { data: [], meta: { requestId: '00000000-0000-4000-8000-000000000944' } },
            '00000000-0000-4000-8000-000000000944',
          )
        }
        if (url.endsWith(`/api/v1/users/${ADMIN_USER_ID}`)) {
          return jsonResponse(
            200,
            {
              data: {
                id: ADMIN_USER_ID,
                username: 'admin-utama',
                name: 'Admin Utama',
                enabled: true,
                role: { id: ADMIN_ROLE_ID, name: 'ADMIN' },
                groupScopes: ['PUTRA'],
                dormitoryIds: [],
                permissionIds: [],
                directDormitoryIds: [],
                permissionOverrides: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000945' },
            },
            '00000000-0000-4000-8000-000000000945',
          )
        }
        if (
          url.endsWith('/api/v1/users/00000000-0000-4000-8000-000000000999')
        ) {
          return secondUserDeferred.promise
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      },
    )

    // 1. Direct URL to /admin/users without user:view -> 403 FORBIDDEN & admin nav hidden
    const { unmount } = render(<App initialEntries={['/admin/users']} />)
    await waitFor(() => {
      expect(screen.getByText('Akses Administrasi Akun Ditolak')).toBeTruthy()
    })
    expect(
      screen.getByText('ID permintaan: 00000000-0000-4000-8000-000000000941'),
    ).toBeTruthy()
    expect(screen.queryByRole('link', { name: /manajemen akun/i })).toBeNull()

    unmount()

    // 2. Self-access block + stale detail clearing when switching user ID
    function UserDetailSwitcher() {
      const navigate = useNavigate()
      return (
        <div>
          <button
            type="button"
            onClick={() =>
              void navigate('/admin/users/00000000-0000-4000-8000-000000000999')
            }
          >
            Buka Akun Lain
          </button>
          <Routes>
            <Route path="/admin/users/:id" element={<UserDetailPage />} />
          </Routes>
        </div>
      )
    }

    const user = userEvent.setup()
    render(
      <MemoryRouter initialEntries={[`/admin/users/${ADMIN_USER_ID}`]}>
        <AuthSessionProvider>
          <MyAccessProvider>
            <UserDetailSwitcher />
          </MyAccessProvider>
        </AuthSessionProvider>
      </MemoryRouter>,
    )

    await waitFor(() => {
      expect(
        screen.getByText('Perubahan Akses Diri Sendiri Diblokir'),
      ).toBeTruthy()
    })

    // Switch to another user ID while pending -> previous user detail must disappear immediately
    await user.click(screen.getByRole('button', { name: 'Buka Akun Lain' }))
    expect(screen.getByText('Memuat detail akun…')).toBeTruthy()
    expect(screen.queryByText('@admin-utama')).toBeNull()

    // Resolve with 404 NOT_FOUND (out of scope)
    secondUserDeferred.resolve(
      jsonResponse(
        404,
        {
          error: {
            code: 'NOT_FOUND',
            message: 'Data tidak ditemukan.',
            details: [],
          },
          meta: { requestId: '00000000-0000-4000-8000-000000000946' },
        },
        '00000000-0000-4000-8000-000000000946',
      ),
    )

    await waitFor(() => {
      expect(screen.getByText('Akun Tidak Ditemukan')).toBeTruthy()
    })
    expect(
      screen.getByText('ID permintaan: 00000000-0000-4000-8000-000000000946'),
    ).toBeTruthy()
  })

  it('blocks role and user detail forms with error alert and retry button when catalog fails with 503, then recovers on retry', async () => {
    const TARGET_USER_ID = '00000000-0000-4000-8000-000000000802'
    let failPermissionCatalog = true
    let failDormitoryCatalog = true

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return adminSessionResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return adminAccessMeResponse()
        }
        if (url.endsWith(`/api/v1/roles/${NEW_ROLE_ID}`)) {
          return jsonResponse(
            200,
            {
              data: {
                id: NEW_ROLE_ID,
                name: 'KOORDINATOR_PUTRA',
                editable: true,
                permissionIds: [PERM_STUDENT_VIEW_ID],
                dormitoryIds: [DORM_PUTRA_ID],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000950' },
            },
            '00000000-0000-4000-8000-000000000950',
          )
        }
        if (url.endsWith(`/api/v1/users/${TARGET_USER_ID}`)) {
          return jsonResponse(
            200,
            {
              data: {
                id: TARGET_USER_ID,
                username: 'staf-putra',
                name: 'Staf Putra',
                enabled: true,
                role: { id: PENGAJAR_ROLE_ID, name: 'PENGAJAR' },
                groupScopes: ['PUTRA'],
                dormitoryIds: [DORM_PUTRA_ID],
                permissionIds: [PERM_STUDENT_VIEW_ID],
                directDormitoryIds: [DORM_PUTRA_ID],
                permissionOverrides: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000953' },
            },
            '00000000-0000-4000-8000-000000000953',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/roles')) {
          return jsonResponse(
            200,
            {
              data: [{ id: PENGAJAR_ROLE_ID, name: 'PENGAJAR' }],
              meta: { requestId: '00000000-0000-4000-8000-000000000954' },
            },
            '00000000-0000-4000-8000-000000000954',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/permissions')) {
          if (failPermissionCatalog) {
            return jsonResponse(
              503,
              {
                error: {
                  code: 'SERVICE_UNAVAILABLE',
                  message: 'Layanan belum siap.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000000951' },
              },
              '00000000-0000-4000-8000-000000000951',
            )
          }
          return jsonResponse(
            200,
            {
              data: FULL_ADMIN_PERMISSIONS,
              meta: { requestId: '00000000-0000-4000-8000-000000000955' },
            },
            '00000000-0000-4000-8000-000000000955',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/dormitories')) {
          if (failDormitoryCatalog) {
            return jsonResponse(
              503,
              {
                error: {
                  code: 'SERVICE_UNAVAILABLE',
                  message: 'Layanan belum siap.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000000952' },
              },
              '00000000-0000-4000-8000-000000000952',
            )
          }
          return jsonResponse(
            200,
            {
              data: ADMIN_DORMITORIES,
              meta: { requestId: '00000000-0000-4000-8000-000000000956' },
            },
            '00000000-0000-4000-8000-000000000956',
          )
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      },
    )

    const user = userEvent.setup()

    // 1. Role detail when permission catalog fails with 503
    const { unmount } = render(
      <App initialEntries={[`/admin/roles/${NEW_ROLE_ID}`]} />,
    )

    await waitFor(() => {
      expect(
        screen.getByText('Gagal Memuat Katalog Permission'),
      ).toBeTruthy()
    })
    expect(
      screen.getByText('ID permintaan: 00000000-0000-4000-8000-000000000951'),
    ).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: /simpan perubahan role/i }),
    ).toBeNull()

    // Retry catalog on role detail -> succeeds
    failPermissionCatalog = false
    failDormitoryCatalog = false
    await user.click(screen.getByRole('button', { name: /coba lagi/i }))

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /simpan perubahan role/i }),
      ).toBeTruthy()
    })
    expect(screen.getByRole('checkbox', { name: 'student:view' })).toBeTruthy()

    unmount()

    // 2. User detail when dormitory catalog fails with 503
    failDormitoryCatalog = true
    render(<App initialEntries={[`/admin/users/${TARGET_USER_ID}`]} />)

    await waitFor(() => {
      expect(
        screen.getByText('Gagal Memuat Katalog Role, Permission & Asrama'),
      ).toBeTruthy()
    })
    expect(
      screen.getByText('ID permintaan: 00000000-0000-4000-8000-000000000952'),
    ).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: /simpan perubahan akses/i }),
    ).toBeNull()

    // Retry catalog on user detail -> succeeds
    failDormitoryCatalog = false
    await user.click(screen.getByRole('button', { name: /coba lagi/i }))

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: /simpan perubahan akses/i }),
      ).toBeTruthy()
    })
    expect(screen.getByText('Staf Putra')).toBeTruthy()
  })

  it('aligns Sidebar navigation with backend permissions: hides role menu for role:delete only and routes user:add-only directly to /admin/users/new', async () => {
    const CREATED_ID = '00000000-0000-4000-8000-000000000855'
    let accessPermissions: Array<{
      id: string
      resource: string
      action: string
    }> = [{ id: PERM_ROLE_DELETE_ID, resource: 'role', action: 'delete' }]

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return adminSessionResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return jsonResponse(
            200,
            {
              data: {
                permissions: accessPermissions,
                groupScopes: ['PUTRA'],
                dormitories: [ADMIN_DORMITORIES[0]],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000960' },
            },
            '00000000-0000-4000-8000-000000000960',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/roles')) {
          return jsonResponse(
            200,
            {
              data: [{ id: PENGAJAR_ROLE_ID, name: 'PENGAJAR' }],
              meta: { requestId: '00000000-0000-4000-8000-000000000961' },
            },
            '00000000-0000-4000-8000-000000000961',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/permissions')) {
          return jsonResponse(
            200,
            {
              data: [
                { id: PERM_USER_ADD_ID, resource: 'user', action: 'add' },
              ],
              meta: { requestId: '00000000-0000-4000-8000-000000000962' },
            },
            '00000000-0000-4000-8000-000000000962',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/dormitories')) {
          return jsonResponse(
            200,
            {
              data: [ADMIN_DORMITORIES[0]],
              meta: { requestId: '00000000-0000-4000-8000-000000000963' },
            },
            '00000000-0000-4000-8000-000000000963',
          )
        }
        if (url.endsWith('/api/v1/users') && method === 'POST') {
          return jsonResponse(
            201,
            {
              data: { id: CREATED_ID },
              meta: { requestId: '00000000-0000-4000-8000-000000000964' },
            },
            '00000000-0000-4000-8000-000000000964',
          )
        }
        throw new Error(`Unexpected fetch URL: ${method} ${url}`)
      },
    )

    // 1. User with ONLY role:delete must NOT see Manajemen Role or Manajemen Akun
    const { unmount } = render(<App initialEntries={['/']} />)
    await screen.findByText('Portal Operasional')
    await waitFor(() => {
      expect(screen.queryByRole('link', { name: /manajemen role/i })).toBeNull()
      expect(screen.queryByRole('link', { name: /manajemen akun/i })).toBeNull()
      expect(screen.queryByRole('link', { name: /buat akun/i })).toBeNull()
    })
    unmount()

    // 2. User with ONLY user:add (without user:view) sees "Buat Akun" -> /admin/users/new,
    //    and submitting stays on /admin/users/new with success banner (no 403 redirect to /admin/users/:id)
    accessPermissions = [
      { id: PERM_USER_ADD_ID, resource: 'user', action: 'add' },
    ]
    const user = userEvent.setup()
    render(<App initialEntries={['/']} />)

    const createUserLink = await screen.findByRole('link', {
      name: /^buat akun$/i,
    })
    expect(createUserLink.getAttribute('href')).toBe('/admin/users/new')
    expect(screen.queryByRole('link', { name: /manajemen akun/i })).toBeNull()
    expect(screen.queryByRole('link', { name: /manajemen role/i })).toBeNull()

    await user.click(createUserLink)

    const nameInput = await screen.findByLabelText(/nama lengkap/i)
    await user.type(nameInput, 'Operator Baru')
    await user.type(screen.getByLabelText(/^username$/i), 'operator-baru')
    await user.type(screen.getByLabelText(/password awal/i), 'rahasia-uji-88')
    await user.click(screen.getByRole('button', { name: /simpan akun baru/i }))

    await waitFor(() => {
      expect(screen.getByText('Akun Baru Berhasil Dibuat')).toBeTruthy()
    })
    expect(
      screen.getByText(new RegExp(`ID: ${CREATED_ID}`)),
    ).toBeTruthy()
    expect(
      screen.getByText('ID permintaan: 00000000-0000-4000-8000-000000000964'),
    ).toBeTruthy()
  })

  it('supports V0f allDormitories mode (requiring two groups and full actor), scopeReview explicit resolution without reject button, and optional fields omitted', async () => {
    const REVIEW_USER_ID = '00000000-0000-4000-8000-000000000860'
    const CREATED_FULL_USER_ID = '00000000-0000-4000-8000-000000000861'

    let actorFullMode = true
    let omitOptionalFields = false
    let reviewUserDetail = {
      id: REVIEW_USER_ID,
      username: 'staf-legacy',
      name: 'Staf Legacy',
      enabled: true,
      role: { id: PENGAJAR_ROLE_ID, name: 'PENGAJAR' },
      allDormitories: false,
      scopeReview: [
        {
          dormitoryId: DORM_PUTRI_ID,
          reason: 'GROUP_NOT_ASSIGNED' as const,
        },
      ],
      groupScopes: ['PUTRA'] as Array<'PUTRA' | 'PUTRI'>,
      dormitoryIds: [DORM_PUTRA_ID],
      permissionIds: [PERM_STUDENT_VIEW_ID],
      directDormitoryIds: [DORM_PUTRA_ID],
      permissionOverrides: [] as Array<{
        permissionId: string
        allow: boolean
      }>,
    }

    const createBodies: Array<Record<string, unknown>> = []
    const accessBodies: Array<Record<string, unknown>> = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return adminSessionResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          const data: Record<string, unknown> = {
            permissions: FULL_ADMIN_PERMISSIONS,
            groupScopes: ['PUTRA', 'PUTRI'],
            dormitories: ADMIN_DORMITORIES,
          }
          if (!omitOptionalFields) {
            data.allDormitories = actorFullMode
          }
          return jsonResponse(
            200,
            {
              data,
              meta: { requestId: '00000000-0000-4000-8000-000000000970' },
            },
            '00000000-0000-4000-8000-000000000970',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/roles')) {
          return jsonResponse(
            200,
            {
              data: [{ id: PENGAJAR_ROLE_ID, name: 'PENGAJAR' }],
              meta: { requestId: '00000000-0000-4000-8000-000000000971' },
            },
            '00000000-0000-4000-8000-000000000971',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/permissions')) {
          return jsonResponse(
            200,
            {
              data: FULL_ADMIN_PERMISSIONS,
              meta: { requestId: '00000000-0000-4000-8000-000000000972' },
            },
            '00000000-0000-4000-8000-000000000972',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/dormitories')) {
          return jsonResponse(
            200,
            {
              data: ADMIN_DORMITORIES,
              meta: { requestId: '00000000-0000-4000-8000-000000000973' },
            },
            '00000000-0000-4000-8000-000000000973',
          )
        }
        if (url.endsWith('/api/v1/users') && method === 'POST') {
          createBodies.push(
            JSON.parse(String(init?.body)) as Record<string, unknown>,
          )
          return jsonResponse(
            201,
            {
              data: { id: CREATED_FULL_USER_ID },
              meta: { requestId: '00000000-0000-4000-8000-000000000974' },
            },
            '00000000-0000-4000-8000-000000000974',
          )
        }
        if (
          url.endsWith(`/api/v1/users/${CREATED_FULL_USER_ID}`) &&
          method === 'GET'
        ) {
          return jsonResponse(
            200,
            {
              data: {
                id: CREATED_FULL_USER_ID,
                username: 'admin-cabang',
                name: 'Admin Cabang',
                enabled: false,
                role: { id: PENGAJAR_ROLE_ID, name: 'PENGAJAR' },
                allDormitories: true,
                scopeReview: [],
                groupScopes: ['PUTRA', 'PUTRI'],
                dormitoryIds: [DORM_PUTRA_ID, DORM_PUTRI_ID],
                permissionIds: [PERM_STUDENT_VIEW_ID],
                directDormitoryIds: [],
                permissionOverrides: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000975' },
            },
            '00000000-0000-4000-8000-000000000975',
          )
        }
        if (
          url.endsWith(`/api/v1/users/${REVIEW_USER_ID}`) &&
          method === 'GET'
        ) {
          const data: Record<string, unknown> = { ...reviewUserDetail }
          if (omitOptionalFields) {
            delete data.allDormitories
            delete data.scopeReview
          }
          return jsonResponse(
            200,
            {
              data,
              meta: {
                requestId: `00000000-0000-4000-8000-00000000097${accessBodies.length + 6}`,
              },
            },
            `00000000-0000-4000-8000-00000000097${accessBodies.length + 6}`,
          )
        }
        if (
          url.endsWith(`/api/v1/users/${REVIEW_USER_ID}/access`) &&
          method === 'PUT'
        ) {
          const body = JSON.parse(String(init?.body)) as Record<string, unknown>
          accessBodies.push(body)
          const nextAll = Boolean(body.allDormitories)
          const nextGroups = body.groups as Array<'PUTRA' | 'PUTRI'>
          const nextDorms = body.dormitoryIds as string[]
          reviewUserDetail = {
            ...reviewUserDetail,
            allDormitories: nextAll,
            groupScopes: nextGroups,
            directDormitoryIds: nextDorms,
            dormitoryIds: nextAll
              ? [DORM_PUTRA_ID, DORM_PUTRI_ID]
              : nextDorms,
            scopeReview:
              nextAll || nextDorms.includes(DORM_PUTRI_ID)
                ? []
                : reviewUserDetail.scopeReview,
          }
          return jsonResponse(
            200,
            {
              data: { updated: true },
              meta: { requestId: '00000000-0000-4000-8000-000000000979' },
            },
            '00000000-0000-4000-8000-000000000979',
          )
        }
        throw new Error(`Unexpected fetch URL: ${method} ${url}`)
      },
    )

    const user = userEvent.setup()

    // 1. Create full-mode account: requires BOTH groups
    const createView = render(<App initialEntries={['/admin/users/new']} />)
    const nameInput = await screen.findByLabelText(/nama lengkap/i)
    expect(screen.getByText('Semua Asrama')).toBeTruthy()
    await user.type(nameInput, 'Admin Cabang')
    await user.type(screen.getByLabelText(/^username$/i), 'admin-cabang')
    await user.type(screen.getByLabelText(/password awal/i), 'rahasia-full-99')
    await user.click(screen.getByRole('checkbox', { name: /^putra$/i }))
    await user.click(
      screen.getByRole('checkbox', { name: /mode semua asrama/i }),
    )
    await user.click(screen.getByRole('button', { name: /simpan akun baru/i }))

    await waitFor(() => {
      expect(
        screen.getByText(
          /mode semua asrama mewajibkan kedua kelompok \(putra dan putri\) dipilih/i,
        ),
      ).toBeTruthy()
    })
    expect(createBodies.length).toBe(0)

    await user.click(screen.getByRole('checkbox', { name: /^putri$/i }))
    await user.click(screen.getByRole('button', { name: /simpan akun baru/i }))
    await waitFor(() => {
      expect(screen.getByText('Akun Baru Berhasil Dibuat')).toBeTruthy()
    })
    expect(createBodies[0]?.allDormitories).toBe(true)
    expect(createBodies[0]?.groups).toEqual(['PUTRA', 'PUTRI'])
    expect(createBodies[0]?.dormitoryIds).toEqual([])
    createView.unmount()

    // 2. Detail account with scopeReview -> explicit assignment resolves review & enables full mode
    const detailView = render(
      <App initialEntries={[`/admin/users/${REVIEW_USER_ID}`]} />,
    )
    const reviewRegion = await screen.findByText(
      /tinjauan hak asrama lama \(scopereview\)/i,
    )
    expect(reviewRegion).toBeTruthy()
    expect(screen.getByText('Asrama Khadijah')).toBeTruthy()
    expect(
      screen.getByText(/pilih kelompok putri terlebih dahulu/i),
    ).toBeTruthy()
    expect(
      screen.queryByRole('button', { name: /tolak|abaikan|hapus catatan/i }),
    ).toBeNull()

    // Enable Putri group -> select review dormitory -> save explicit assignment
    await user.click(screen.getByRole('checkbox', { name: /^putri$/i }))
    await user.click(
      screen.getByRole('button', { name: /pilih untuk ditetapkan/i }),
    )
    await user.click(
      screen.getByRole('checkbox', {
        name: /mengganti seluruh role, kelompok/i,
      }),
    )
    await user.click(
      screen.getByRole('button', { name: /simpan perubahan akses/i }),
    )

    await waitFor(() => {
      expect(screen.getByText('Hak Akses & Cakupan Diperbarui')).toBeTruthy()
    })
    expect(accessBodies[0]?.allDormitories).toBe(false)
    expect(accessBodies[0]?.dormitoryIds).toEqual([
      DORM_PUTRA_ID,
      DORM_PUTRI_ID,
    ])
    await waitFor(() => {
      expect(
        screen.getByText(/daftar kosong bukan bukti bahwa akun tidak memiliki/i),
      ).toBeTruthy()
    })

    // Upgrade target to allDormitories: true explicitly
    await user.click(
      screen.getByRole('checkbox', { name: /mode semua asrama/i }),
    )
    await user.click(
      screen.getByRole('checkbox', {
        name: /mengganti seluruh role, kelompok/i,
      }),
    )
    await user.click(
      screen.getByRole('button', { name: /simpan perubahan akses/i }),
    )

    await waitFor(() => {
      expect(screen.getByText('Mode Semua Asrama (Otomatis)')).toBeTruthy()
    })
    expect(accessBodies[1]?.allDormitories).toBe(true)
    expect(accessBodies[1]?.dormitoryIds).toEqual([])
    detailView.unmount()

    // 3. Non-full actor & omitted optional fields (backward-compatible runtime validator)
    actorFullMode = false
    omitOptionalFields = true
    render(<App initialEntries={[`/admin/users/${REVIEW_USER_ID}`]} />)

    await waitFor(() => {
      expect(screen.getByText('Staf Legacy')).toBeTruthy()
    })
    expect(screen.queryByText('Semua Asrama')).toBeNull()
    expect(
      screen
        .getByRole('checkbox', { name: /mode semua asrama/i })
        .getAttribute('aria-disabled') === 'true',
    ).toBe(true)
  })

  it('groups permissions by resource in role checklist and user override editor with group actions and filters', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = String(input)
        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return adminSessionResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return adminAccessMeResponse()
        }
        if (url.endsWith('/api/v1/admin/catalog/roles')) {
          return jsonResponse(
            200,
            {
              data: [{ id: PENGAJAR_ROLE_ID, name: 'PENGAJAR' }],
              meta: { requestId: '00000000-0000-4000-8000-000000000980' },
            },
            '00000000-0000-4000-8000-000000000980',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/permissions')) {
          return jsonResponse(
            200,
            {
              data: FULL_ADMIN_PERMISSIONS,
              meta: { requestId: '00000000-0000-4000-8000-000000000981' },
            },
            '00000000-0000-4000-8000-000000000981',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/dormitories')) {
          return jsonResponse(
            200,
            {
              data: ADMIN_DORMITORIES,
              meta: { requestId: '00000000-0000-4000-8000-000000000982' },
            },
            '00000000-0000-4000-8000-000000000982',
          )
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      },
    )

    const user = userEvent.setup()

    // 1. Role permission grouping: Pilih Semua & Kosongkan per resource group
    const roleView = render(<App initialEntries={['/admin/roles/new']} />)
    await screen.findByLabelText(/nama role/i)

    expect(screen.getByText('Data Santri')).toBeTruthy()
    expect(screen.getByText('0 / 9 dipilih')).toBeTruthy()

    const roleGroupSelectButtons = screen.getAllByRole('button', {
      name: /pilih semua/i,
    })
    // Groups sorted alphabetically: role (4), student (1), user (4) -> index 0 is 'role'
    await user.click(roleGroupSelectButtons[0])
    expect(screen.getByText('4 / 9 dipilih')).toBeTruthy()
    expect(screen.getByText('4/4 dipilih')).toBeTruthy()

    await user.click(screen.getByRole('button', { name: /kosongkan/i }))
    expect(screen.getByText('0 / 9 dipilih')).toBeTruthy()
    roleView.unmount()

    // 2. User override grouping: set allow/deny, filter "Hanya Diatur", and Reset Grup
    render(<App initialEntries={['/admin/users/new']} />)
    await screen.findByLabelText(/nama lengkap/i)

    await user.click(screen.getByLabelText('Override student:view'))
    await user.click(
      await screen.findByRole('option', { name: 'Izinkan (Grant)' }),
    )
    await user.click(screen.getByLabelText('Override user:delete'))
    await user.click(
      await screen.findByRole('option', { name: 'Tolak (Deny)' }),
    )

    expect(screen.getByText('2 diatur')).toBeTruthy()
    expect(screen.getAllByText('1 Izinkan').length).toBeGreaterThan(0)
    expect(screen.getAllByText('1 Tolak').length).toBeGreaterThan(0)

    await user.click(screen.getByRole('button', { name: /hanya diatur/i }))
    expect(screen.getByLabelText('Override student:view')).toBeTruthy()
    expect(screen.getByLabelText('Override user:delete')).toBeTruthy()
    expect(screen.queryByLabelText('Override role:view')).toBeNull()

    const resetGroupButtons = screen.getAllByRole('button', {
      name: /reset grup/i,
    })
    await user.click(resetGroupButtons[0])
    expect(screen.getByText('1 diatur')).toBeTruthy()
  })

  it('warns when an active user has empty scope and pre-fills groupScopes + dormitories from teacherAssignment before saving access', async () => {
    const TEACHER_USER_ID = '00000000-0000-4000-8000-000000000890'
    const TEACHER_RECORD_ID = '00000000-0000-4000-8000-000000000891'

    let teacherUserDetail = {
      id: TEACHER_USER_ID,
      username: 'ustadz-ali',
      name: 'Ustadz Ali',
      enabled: true,
      role: { id: PENGAJAR_ROLE_ID, name: 'PENGAJAR' },
      allDormitories: false,
      teacherAssignment: {
        teacherId: TEACHER_RECORD_ID,
        name: 'Ustadz Ali',
        active: true,
        dormitories: [
          {
            id: DORM_PUTRA_ID,
            name: 'Asrama Zaid',
            groupScope: 'PUTRA' as const,
          },
        ],
        outOfScopeDormitoryCount: 0,
      },
      scopeReview: [] as Array<{
        dormitoryId: string
        reason: 'GROUP_NOT_ASSIGNED'
      }>,
      groupScopes: [] as Array<'PUTRA' | 'PUTRI'>,
      dormitoryIds: [] as string[],
      permissionIds: [PERM_STUDENT_VIEW_ID],
      directDormitoryIds: [] as string[],
      permissionOverrides: [] as Array<{
        permissionId: string
        allow: boolean
      }>,
    }

    const accessPayloads: Array<Record<string, unknown>> = []

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const method = init?.method ?? 'GET'

        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return adminSessionResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return jsonResponse(
            200,
            {
              data: {
                permissions: FULL_ADMIN_PERMISSIONS,
                groupScopes: ['PUTRA', 'PUTRI'],
                dormitories: ADMIN_DORMITORIES,
                allDormitories: true,
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000990' },
            },
            '00000000-0000-4000-8000-000000000990',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/roles')) {
          return jsonResponse(
            200,
            {
              data: [
                { id: ADMIN_ROLE_ID, name: 'ADMIN' },
                { id: PENGAJAR_ROLE_ID, name: 'PENGAJAR' },
              ],
              meta: { requestId: '00000000-0000-4000-8000-000000000991' },
            },
            '00000000-0000-4000-8000-000000000991',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/permissions')) {
          return jsonResponse(
            200,
            {
              data: FULL_ADMIN_PERMISSIONS,
              meta: { requestId: '00000000-0000-4000-8000-000000000992' },
            },
            '00000000-0000-4000-8000-000000000992',
          )
        }
        if (url.endsWith('/api/v1/admin/catalog/dormitories')) {
          return jsonResponse(
            200,
            {
              data: ADMIN_DORMITORIES,
              meta: { requestId: '00000000-0000-4000-8000-000000000993' },
            },
            '00000000-0000-4000-8000-000000000993',
          )
        }
        if (
          url.endsWith(`/api/v1/users/${TEACHER_USER_ID}`) &&
          method === 'GET'
        ) {
          return jsonResponse(
            200,
            {
              data: teacherUserDetail,
              meta: { requestId: '00000000-0000-4000-8000-000000000994' },
            },
            '00000000-0000-4000-8000-000000000994',
          )
        }
        if (
          url.endsWith(`/api/v1/users/${TEACHER_USER_ID}/access`) &&
          method === 'PUT'
        ) {
          const parsed = JSON.parse(String(init?.body ?? '{}')) as Record<
            string,
            unknown
          >
          accessPayloads.push(parsed)
          teacherUserDetail = {
            ...teacherUserDetail,
            groupScopes: (parsed.groups as Array<'PUTRA' | 'PUTRI'>) ?? [],
            dormitoryIds: (parsed.dormitoryIds as string[]) ?? [],
            directDormitoryIds: (parsed.dormitoryIds as string[]) ?? [],
          }
          return jsonResponse(
            200,
            {
              data: { updated: true },
              meta: { requestId: '00000000-0000-4000-8000-000000000995' },
            },
            '00000000-0000-4000-8000-000000000995',
          )
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      },
    )

    const user = userEvent.setup()
    render(<App initialEntries={[`/admin/users/${TEACHER_USER_ID}`]} />)

    expect(
      await screen.findByText(/cakupan kelompok & asrama masih kosong/i),
    ).toBeTruthy()
    expect(
      screen.getByText(/terhubung ke data pengajar/i),
    ).toBeTruthy()
    expect(screen.getByText('Asrama Zaid (Putra)')).toBeTruthy()

    await user.click(
      screen.getByRole('button', {
        name: /gunakan asrama & kelompok pengajar/i,
      }),
    )
    expect(
      screen.getByRole('button', {
        name: /cakupan pengajar sudah dipilih/i,
      }),
    ).toBeTruthy()

    await user.click(
      screen.getByRole('checkbox', {
        name: /mengganti seluruh role, kelompok/i,
      }),
    )
    await user.click(
      screen.getByRole('button', { name: /simpan perubahan akses/i }),
    )

    await waitFor(() => {
      expect(screen.getByText('Hak Akses & Cakupan Diperbarui')).toBeTruthy()
    })
    expect(accessPayloads[0]?.groups).toEqual(['PUTRA'])
    expect(accessPayloads[0]?.dormitoryIds).toEqual([DORM_PUTRA_ID])
    await waitFor(() => {
      expect(
        screen.queryByText(/cakupan kelompok & asrama masih kosong/i),
      ).toBeNull()
    })
  })
})
