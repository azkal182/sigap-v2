import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'

const REQ_ID = '00000000-0000-4000-8000-00000000c200'
const PERIOD_ID = '00000000-0000-4000-8000-00000000c201'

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
  cleanup()
  vi.restoreAllMocks()
})

describe('App V6c-2 surveys admin and public respondent flows', () => {
  it('allows public respondent to look up NIS and submit active survey without login', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url =
        typeof input === 'string'
          ? input
          : input instanceof URL
            ? input.pathname + input.search
            : input.url
      const method = init?.method ?? 'GET'

      if (url === '/api/v1/auth/me') {
        return jsonResponse(
          {
            error: { code: 'UNAUTHENTICATED', message: 'Sesi tidak valid.', details: [] },
            meta: { requestId: REQ_ID },
          },
          401,
        )
      }
      if (url === '/api/v1/public/surveys/active' && method === 'GET') {
        return jsonResponse({
          data: {
            id: PERIOD_ID,
            name: 'Survei Semester Ganjil 2026',
            startsAt: null,
            endsAt: null,
            template: {
              version: 1,
              title: 'Evaluasi Pembelajaran',
              fields: [
                {
                  key: 'q1',
                  label: 'Kualitas Pengajaran',
                  type: 'rating_5',
                  required: true,
                  comment: {
                    enabled: true,
                    key: 'q1_note',
                    label: 'Alasan Penilaian',
                    required: true,
                  },
                },
              ],
            },
          },
          meta: { requestId: REQ_ID },
        })
      }
      if (url.startsWith('/api/v1/public/surveys/students/lookup') && method === 'GET') {
        return jsonResponse({
          data: {
            studentId: '00000000-0000-4000-8000-000000009001',
            nis: '2026001',
            name: 'Santri Publik',
            dormitoryName: 'Asrama Putra',
            alreadySubmitted: false,
          },
          meta: { requestId: REQ_ID },
        })
      }
      if (url === `/api/v1/public/surveys/${PERIOD_ID}/responses` && method === 'POST') {
        return jsonResponse(
          {
            data: {
              id: '00000000-0000-4000-8000-00000000c299',
              periodId: PERIOD_ID,
              avgScore: 5,
              nps: null,
              createdAt: '2026-12-09T03:00:00Z',
            },
            meta: { requestId: REQ_ID },
          },
          201,
        )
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
    render(<App initialEntries={['/survey']} />)

    expect(await screen.findByText(/Evaluasi Pembelajaran/i)).toBeTruthy()
    await user.type(screen.getByLabelText(/NIS Santri/i), '2026001')
    await user.click(screen.getByRole('button', { name: /Cari NIS/i }))
    expect(await screen.findByText(/Santri Publik/i)).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '5' }))
    await user.type(
      screen.getByLabelText(/Alasan Penilaian/i),
      'Sangat jelas dan rapi',
    )
    await user.click(
      screen.getByRole('button', { name: /Kirim Jawaban Survei/i }),
    )
    expect(
      await screen.findByText(/Jawaban Survei Tersimpan/i),
    ).toBeTruthy()
  })

  it('allows admin to view survey stats and CSV export link', async () => {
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
            csrfToken: 'csrf-v6c2',
          },
          meta: { requestId: REQ_ID },
        })
      }
      if (url === '/api/v1/access/me') {
        return jsonResponse({
          data: {
            permissions: [
              { id: '00000000-0000-4000-8000-000000008201', resource: 'survey', action: 'manage' },
            ],
            groupScopes: ['PUTRA', 'PUTRI'],
            allDormitories: true,
            dormitories: [],
          },
          meta: { requestId: REQ_ID },
        })
      }
      if (url === '/api/v1/admin/surveys/periods' && method === 'GET') {
        return jsonResponse({
          data: [
            {
              id: PERIOD_ID,
              name: 'Survei Semester Ganjil 2026',
              startsAt: null,
              endsAt: null,
              isActive: true,
              template: { version: 1, title: 'Evaluasi', fields: [] },
              responseCount: 12,
              createdAt: '2026-12-09T01:00:00Z',
            },
          ],
          meta: { requestId: REQ_ID },
        })
      }
      if (url === `/api/v1/admin/surveys/periods/${PERIOD_ID}/stats` && method === 'GET') {
        return jsonResponse({
          data: {
            periodId: PERIOD_ID,
            periodName: 'Survei Semester Ganjil 2026',
            totalResponses: 12,
            overallRatingMean: 4.5,
            storedAvgScoreMean: 4.5,
            ratingFields: [
              {
                key: 'q1',
                label: 'Kualitas Pengajaran',
                answeredCount: 10,
                average: 4.5,
                distribution: { '1': 0, '2': 0, '3': 0, '4': 5, '5': 5 },
              },
            ],
            npsFields: [],
            comments: [],
          },
          meta: { requestId: REQ_ID },
        })
      }
      return jsonResponse(
        {
          error: { code: 'NOT_FOUND', message: `Unhandled ${method} ${url}`, details: [] },
          meta: { requestId: REQ_ID },
        },
        404,
      )
    })

    render(<App initialEntries={['/admin/surveys']} />)

    expect(
      await screen.findByRole('heading', { name: /Survei & Periode/i }),
    ).toBeTruthy()
    expect(await screen.findByText(/Kualitas Pengajaran/i)).toBeTruthy()
    const csvLink = await screen.findByRole('link', {
      name: /Unduh Komentar CSV/i,
    })
    expect(csvLink.getAttribute('href')).toContain(
      `/api/v1/admin/surveys/periods/${PERIOD_ID}/comments.csv`,
    )
  })
})
