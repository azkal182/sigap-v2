import { cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import { getCsrfToken, setCsrfToken } from '@/lib/api-client'

function jsonResponse(
  status: number,
  body: unknown,
  requestId = '00000000-0000-4000-8000-000000000100',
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
      meta: { requestId: '00000000-0000-4000-8000-000000000101' },
    },
    '00000000-0000-4000-8000-000000000101',
  )
}

function emptyAccessResponse() {
  return jsonResponse(
    200,
    {
      data: {
        permissions: [],
        groupScopes: [],
        dormitories: [],
      },
      meta: { requestId: '00000000-0000-4000-8000-000000000199' },
    },
    '00000000-0000-4000-8000-000000000199',
  )
}

describe('App A0 authentication, React Router, Sidebar, and RHF+Zod flow', () => {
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

  it('redirects unauthenticated root / to /login, validates with Zod+RHF, handles 401/429 errors, and navigates into AppShell with Sidebar on login', async () => {
    let loginAttempts = 0
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return emptyAccessResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return jsonResponse(
            401,
            {
              error: {
                code: 'UNAUTHENTICATED',
                message: 'Kredensial atau sesi tidak valid.',
                details: [],
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000102' },
            },
            '00000000-0000-4000-8000-000000000102',
          )
        }
        if (url.endsWith('/api/v1/auth/login') && init?.method === 'POST') {
          loginAttempts += 1
          const payload = JSON.parse(String(init.body)) as {
            username: string
            password: string
          }
          if (payload.password === 'wrong-password') {
            return jsonResponse(
              401,
              {
                error: {
                  code: 'UNAUTHENTICATED',
                  message: 'Kredensial atau sesi tidak valid.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000000103' },
              },
              '00000000-0000-4000-8000-000000000103',
            )
          }
          if (payload.password === 'rate-limit') {
            return jsonResponse(
              429,
              {
                error: {
                  code: 'RATE_LIMITED',
                  message: 'Terlalu banyak percobaan.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000000104' },
              },
              '00000000-0000-4000-8000-000000000104',
            )
          }
          return jsonResponse(
            200,
            {
              data: {
                user: {
                  id: '00000000-0000-4000-8000-000000000201',
                  username: payload.username,
                  name: 'Ustadz Ahmad',
                  role: {
                    id: '00000000-0000-4000-8000-000000000301',
                    name: 'PENGAJAR',
                  },
                },
                csrfToken: 'csrf-token-from-login',
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000105' },
            },
            '00000000-0000-4000-8000-000000000105',
          )
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      },
    )

    const user = userEvent.setup()
    render(<App initialEntries={['/']} />)

    const loginSection = await screen.findByRole('region', {
      name: /masuk pengguna operasional/i,
    })

    // 1. Zod + React Hook Form validation for empty submit
    await user.click(
      within(loginSection).getByRole('button', { name: /masuk/i }),
    )
    expect(
      await within(loginSection).findByText('Username wajib diisi.'),
    ).toBeTruthy()
    expect(
      within(loginSection).getByText('Password wajib diisi.'),
    ).toBeTruthy()
    expect(loginAttempts).toBe(0)

    // 2. Server-side 401 invalid credentials
    await user.type(within(loginSection).getByLabelText(/username/i), 'ahmad')
    await user.type(
      within(loginSection).getByLabelText(/password/i),
      'wrong-password',
    )
    await user.click(
      within(loginSection).getByRole('button', { name: /masuk/i }),
    )

    await waitFor(() => {
      expect(within(loginSection).getByRole('alert').textContent).toContain(
        'Kredensial atau sesi tidak valid.',
      )
    })
    expect(
      within(loginSection).getByText(
        'ID permintaan: 00000000-0000-4000-8000-000000000103',
      ),
    ).toBeTruthy()

    // 3. Server-side 429 rate limited
    const passwordInput = within(loginSection).getByLabelText(/password/i)
    await user.clear(passwordInput)
    await user.type(passwordInput, 'rate-limit')
    await user.click(
      within(loginSection).getByRole('button', { name: /masuk/i }),
    )

    await waitFor(() => {
      expect(within(loginSection).getByRole('alert').textContent).toContain(
        'Terlalu banyak percobaan.',
      )
    })

    // 4. Successful login via Enter key transitions to ProtectedRoute AppShell with Sidebar & SessionWorkspace
    await user.clear(passwordInput)
    await user.type(passwordInput, 'correct-password{Enter}')

    const sessionSection = await screen.findByRole('region', {
      name: /sesi pengguna aktif/i,
    })
    expect(within(sessionSection).getByText('Ustadz Ahmad')).toBeTruthy()
    expect(within(sessionSection).getByText('ahmad')).toBeTruthy()
    expect(within(sessionSection).getByText('PENGAJAR')).toBeTruthy()
    expect(screen.getAllByText('Utama').length).toBeGreaterThanOrEqual(1)
    expect(
      screen.getAllByRole('link', { name: /beranda/i }).length,
    ).toBeGreaterThanOrEqual(1)
    expect(
      screen.getByRole('link', { name: /keamanan & password/i }),
    ).toBeTruthy()
    expect(getCsrfToken()).toBe('csrf-token-from-login')
  })

  it('redirects authenticated user from /login to /, navigates via Sidebar to /account/security, and supports voluntary password change & logout', async () => {
    let seenCsrfOnPasswordChange: string | null = null
    let seenCsrfOnLogout: string | null = null

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        const headers = new Headers(init?.headers)
        if (url.endsWith('/health/ready')) {
          return readyResponse()
        }
        if (url.endsWith('/api/v1/access/me')) {
          return emptyAccessResponse()
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return jsonResponse(
            200,
            {
              data: {
                user: {
                  id: '00000000-0000-4000-8000-000000000202',
                  username: 'petugas-uks',
                  name: 'Petugas UKS',
                  role: {
                    id: '00000000-0000-4000-8000-000000000304',
                    name: 'UKS',
                  },
                },
                csrfToken: 'csrf-session-active',
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000110' },
            },
            '00000000-0000-4000-8000-000000000110',
          )
        }
        if (
          url.endsWith('/api/v1/auth/change-password') &&
          init?.method === 'POST'
        ) {
          seenCsrfOnPasswordChange = headers.get('x-csrf-token')
          const body = JSON.parse(String(init.body)) as {
            currentPassword: string
            newPassword: string
          }
          if (body.currentPassword === 'wrong-old') {
            return jsonResponse(
              401,
              {
                error: {
                  code: 'UNAUTHENTICATED',
                  message: 'Kredensial atau sesi tidak valid.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000000111' },
              },
              '00000000-0000-4000-8000-000000000111',
            )
          }
          return jsonResponse(
            200,
            {
              data: {
                changed: true,
                reauthenticationRequired: true,
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000112' },
            },
            '00000000-0000-4000-8000-000000000112',
          )
        }
        if (url.endsWith('/api/v1/auth/login') && init?.method === 'POST') {
          return jsonResponse(
            200,
            {
              data: {
                user: {
                  id: '00000000-0000-4000-8000-000000000202',
                  username: 'petugas-uks',
                  name: 'Petugas UKS',
                  role: {
                    id: '00000000-0000-4000-8000-000000000304',
                    name: 'UKS',
                  },
                },
                csrfToken: 'csrf-after-relogin',
              },
              meta: { requestId: '00000000-0000-4000-8000-000000000113' },
            },
            '00000000-0000-4000-8000-000000000113',
          )
        }
        if (url.endsWith('/api/v1/auth/logout') && init?.method === 'POST') {
          seenCsrfOnLogout = headers.get('x-csrf-token')
          return jsonResponse(
            200,
            {
              data: { loggedOut: true },
              meta: { requestId: '00000000-0000-4000-8000-000000000114' },
            },
            '00000000-0000-4000-8000-000000000114',
          )
        }
        throw new Error(`Unexpected fetch URL: ${url}`)
      },
    )

    const user = userEvent.setup()
    // Starting on /login when already authenticated should redirect via GuestRoute to /
    render(<App initialEntries={['/login']} />)

    let sessionSection = await screen.findByRole('region', {
      name: /sesi pengguna aktif/i,
    })
    expect(within(sessionSection).getByText('Petugas UKS')).toBeTruthy()
    expect(within(sessionSection).getByText('UKS')).toBeTruthy()
    expect(getCsrfToken()).toBe('csrf-session-active')

    // Navigate via Sidebar link to /account/security (opens password form automatically)
    await user.click(
      screen.getByRole('link', { name: /keamanan & password/i }),
    )

    sessionSection = await screen.findByRole('region', {
      name: /sesi pengguna aktif/i,
    })

    const currentPasswordInput =
      within(sessionSection).getByLabelText(/password saat ini/i)
    const newPasswordInput =
      within(sessionSection).getByLabelText(/password baru/i)
    const saveButton = within(sessionSection).getByRole('button', {
      name: /simpan password baru/i,
    })

    // 1. Zod validation: new password < 8 bytes
    await user.type(currentPasswordInput, 'old-password-123')
    await user.type(newPasswordInput, 'short')
    await user.click(saveButton)
    expect(
      await within(sessionSection).findByText(
        'Password baru harus terdiri dari 8 sampai 72 byte.',
      ),
    ).toBeTruthy()

    // 2. Zod validation: new password same as old password
    await user.clear(newPasswordInput)
    await user.type(newPasswordInput, 'old-password-123')
    await user.click(saveButton)
    expect(
      await within(sessionSection).findByText(
        'Password baru harus berbeda dari password lama.',
      ),
    ).toBeTruthy()

    // 3. Server error: wrong current password (401)
    await user.clear(currentPasswordInput)
    await user.type(currentPasswordInput, 'wrong-old')
    await user.clear(newPasswordInput)
    await user.type(newPasswordInput, 'new-password-456')
    await user.click(saveButton)

    await waitFor(() => {
      expect(within(sessionSection).getByRole('alert').textContent).toContain(
        'Kredensial atau sesi tidak valid.',
      )
    })

    // 4. Successful password change -> clears session & CSRF token -> ProtectedRoute redirects to /login
    await user.clear(currentPasswordInput)
    await user.type(currentPasswordInput, 'old-password-123')
    await user.click(saveButton)

    const loginSection = await screen.findByRole('region', {
      name: /masuk pengguna operasional/i,
    })
    expect(seenCsrfOnPasswordChange).toBe('csrf-session-active')
    expect(getCsrfToken()).toBeNull()
    expect(within(loginSection).getByRole('status').textContent).toContain(
      'Password berhasil diperbarui. Silakan masuk kembali dengan password baru Anda.',
    )

    // 5. Log back in and test Logout
    await user.type(
      within(loginSection).getByLabelText(/username/i),
      'petugas-uks',
    )
    await user.type(
      within(loginSection).getByLabelText(/password/i),
      'new-password-456',
    )
    await user.click(
      within(loginSection).getByRole('button', { name: /masuk/i }),
    )

    const reloggedSection = await screen.findByRole('region', {
      name: /sesi pengguna aktif/i,
    })
    expect(getCsrfToken()).toBe('csrf-after-relogin')

    await user.click(
      within(reloggedSection).getByRole('button', { name: /^keluar$/i }),
    )
    await user.click(
      await screen.findByRole('button', { name: /ya, keluar/i }),
    )

    const loggedOutLoginSection = await screen.findByRole('region', {
      name: /masuk pengguna operasional/i,
    })
    expect(seenCsrfOnLogout).toBe('csrf-after-relogin')
    expect(getCsrfToken()).toBeNull()
    expect(
      within(loggedOutLoginSection).getByRole('status').textContent,
    ).toContain('Anda telah keluar dari sesi.')
  })

  it('displays error alert with requestId when sidebar logout returns 503 and disables sidebar logout while password change is in flight', async () => {
    let passwordChangeSignal: AbortSignal | undefined
    let resolvePasswordChange!: (response: Response) => void
    let logoutCalls = 0

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input)
        if (url.endsWith('/health/ready')) {
          return Promise.resolve(readyResponse())
        }
        if (url.endsWith('/api/v1/access/me')) {
          return Promise.resolve(emptyAccessResponse())
        }
        if (url.endsWith('/api/v1/auth/me')) {
          return Promise.resolve(
            jsonResponse(
              200,
              {
                data: {
                  user: {
                    id: '00000000-0000-4000-8000-000000000205',
                    username: 'admin-pondok',
                    name: 'Admin Pondok',
                    role: {
                      id: '00000000-0000-4000-8000-000000000302',
                      name: 'ADMIN',
                    },
                  },
                  csrfToken: 'csrf-sidebar-test',
                },
                meta: { requestId: '00000000-0000-4000-8000-000000000150' },
              },
              '00000000-0000-4000-8000-000000000150',
            ),
          )
        }
        if (url.endsWith('/api/v1/auth/logout') && init?.method === 'POST') {
          logoutCalls += 1
          return Promise.resolve(
            jsonResponse(
              503,
              {
                error: {
                  code: 'SERVICE_UNAVAILABLE',
                  message: 'Layanan belum siap.',
                  details: [],
                },
                meta: { requestId: '00000000-0000-4000-8000-000000000151' },
              },
              '00000000-0000-4000-8000-000000000151',
            ),
          )
        }
        if (
          url.endsWith('/api/v1/auth/change-password') &&
          init?.method === 'POST'
        ) {
          passwordChangeSignal = init?.signal ?? undefined
          return new Promise<Response>((resolve) => {
            resolvePasswordChange = resolve
          })
        }
        return Promise.reject(new Error(`Unexpected fetch URL: ${url}`))
      },
    )

    const user = userEvent.setup()
    render(<App initialEntries={['/account/security']} />)

    const sessionSection = await screen.findByRole('region', {
      name: /sesi pengguna aktif/i,
    })

    // 1. Click sidebar logout button -> 503 failure -> displays error & requestId while staying in session
    const sidebarLogoutButton = screen.getByRole('button', {
      name: /keluar dari sesi/i,
    })
    await user.click(sidebarLogoutButton)
    await user.click(
      await screen.findByRole('button', { name: /ya, keluar/i }),
    )

    await waitFor(() => {
      expect(within(sessionSection).getByRole('alert').textContent).toContain(
        'Gagal Mengakhiri Sesi',
      )
    })
    expect(within(sessionSection).getByRole('alert').textContent).toContain(
      'Layanan belum siap.',
    )
    expect(
      within(sessionSection).getByText(
        'ID permintaan: 00000000-0000-4000-8000-000000000151',
      ),
    ).toBeTruthy()
    expect(logoutCalls).toBe(1)

    // 2. Start password change -> verify sidebar logout and workspace logout are disabled and password change signal is not aborted
    await user.type(
      within(sessionSection).getByLabelText(/password saat ini/i),
      'current-password-123',
    )
    await user.type(
      within(sessionSection).getByLabelText(/password baru/i),
      'new-password-456',
    )
    await user.click(
      within(sessionSection).getByRole('button', {
        name: /simpan password baru/i,
      }),
    )

    await waitFor(() => {
      expect(passwordChangeSignal).toBeDefined()
    })
    expect(
      (
        screen.getByRole('button', {
          name: /keluar dari sesi/i,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true)
    expect(
      (
        within(sessionSection).getByRole('button', {
          name: /^keluar$/i,
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true)

    // Even if user attempts to click sidebar logout while disabled, password change is not aborted and no second logout call occurs
    await user.click(sidebarLogoutButton)
    expect(logoutCalls).toBe(1)
    expect(passwordChangeSignal?.aborted).toBe(false)

    // Resolve password change -> transitions cleanly to /login
    resolvePasswordChange(
      jsonResponse(
        200,
        {
          data: {
            changed: true,
            reauthenticationRequired: true,
          },
          meta: { requestId: '00000000-0000-4000-8000-000000000152' },
        },
        '00000000-0000-4000-8000-000000000152',
      ),
    )

    const loginSection = await screen.findByRole('region', {
      name: /masuk pengguna operasional/i,
    })
    expect(within(loginSection).getByRole('status').textContent).toContain(
      'Password berhasil diperbarui.',
    )
  })
})
