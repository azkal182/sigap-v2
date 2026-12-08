import { cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from '@/app/App'
import type { ShadowEventItem, ShadowSummaryData } from '@/features/shadow'
import { setCsrfToken } from '@/lib/api-client'

const EVT_1_ID = '00000000-0000-4000-8000-000000008101'
const EVT_2_ID = '00000000-0000-4000-8000-000000008102'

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
        username: 'admin.shadow',
        name: 'Admin Shadow',
        role: {
          id: '00000000-0000-4000-8000-000000000101',
          name: 'Administrator',
        },
      },
      csrfToken: 'csrf-v1s-test',
    },
    meta: { requestId: '00000000-0000-4000-8000-000000009992' },
  })
}

function accessMeResponse(
  perms: [string, string][],
  groupScopes: ('PUTRA' | 'PUTRI')[] = ['PUTRA', 'PUTRI'],
) {
  return jsonResponse(200, {
    data: {
      allDormitories: true,
      permissions: perms.map(([resource, action], idx) => ({
        id: `00000000-0000-4000-8000-0000000080${String(idx + 1).padStart(2, '0')}`,
        resource,
        action,
      })),
      groupScopes,
      dormitories: [
        {
          id: '00000000-0000-4000-8000-000000000301',
          name: 'Asrama A',
          groupScope: 'PUTRA',
        },
      ],
    },
    meta: { requestId: '00000000-0000-4000-8000-000000009993' },
  })
}

function sampleSummary(): ShadowSummaryData {
  return {
    totals: { total: 2, pending: 0, processing: 0, succeeded: 1, failed: 1 },
    comparisons: {
      matched: 0,
      mismatched: 1,
      uncompared: 1,
      intentionalDiff: 0,
    },
    oldestPendingAt: null,
    oldestPendingAgeSeconds: null,
    lastProcessedAt: '2026-12-08T04:00:00.000000Z',
    latestSourceSnapshotId: 'snap-20261208',
    domains: [
      {
        domain: 'attendance',
        coverageState: 'PARTIAL',
        sourceSnapshotId: 'snap-20261208',
        lastProcessedAt: '2026-12-08T04:00:00.000000Z',
        notes: 'Pilot perbandingan absensi sintetis.',
        totalEvents: 2,
        pending: 0,
        processing: 0,
        succeeded: 1,
        failed: 1,
        matched: 0,
        mismatched: 1,
        uncompared: 1,
        intentionalDiff: 0,
      },
      {
        domain: 'uks',
        coverageState: 'NOT_CAPTURED',
        sourceSnapshotId: null,
        lastProcessedAt: null,
        notes: 'Domain UKS belum diimplementasikan.',
        totalEvents: 0,
        pending: 0,
        processing: 0,
        succeeded: 0,
        failed: 0,
        matched: 0,
        mismatched: 0,
        uncompared: 0,
        intentionalDiff: 0,
      },
    ],
  }
}

describe('App V1s shadow monitoring flows', () => {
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

  it('displays summary, domain coverage (PARTIAL vs NOT_CAPTURED), events list, event detail by ID, and FAILED retry flow', async () => {
    const user = userEvent.setup()
    let failedEvent: ShadowEventItem = {
      id: EVT_2_ID,
      domain: 'attendance',
      eventType: 'attendance.submit',
      sourceSnapshotId: 'snap-20261208',
      sourceVersion: 'legacy-v1',
      status: 'FAILED',
      comparisonStatus: 'UNCOMPARED',
      attempts: 3,
      occurredAt: '2026-12-08T03:50:00.000000Z',
      receivedAt: '2026-12-08T03:51:00.000000Z',
      processedAt: '2026-12-08T03:52:00.000000Z',
      nextRetryAt: null,
      errorCode: 'DEPENDENCY_TIMEOUT',
      errorSummary: 'Target shadow DB timeout saat replay.',
      comparedCount: 0,
      mismatchCount: 0,
      workerId: 'shadow-worker-1',
    }
    const mismatchEvent: ShadowEventItem = {
      id: EVT_1_ID,
      domain: 'attendance',
      eventType: 'attendance.submit',
      sourceSnapshotId: 'snap-20261208',
      sourceVersion: 'legacy-v1',
      status: 'SUCCEEDED',
      comparisonStatus: 'MISMATCH',
      attempts: 1,
      occurredAt: '2026-12-08T03:40:00.000000Z',
      receivedAt: '2026-12-08T03:41:00.000000Z',
      processedAt: '2026-12-08T03:42:00.000000Z',
      nextRetryAt: null,
      errorCode: null,
      errorSummary: null,
      comparedCount: 25,
      mismatchCount: 2,
      workerId: 'shadow-worker-1',
    }

    let retryCalled = false

    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = typeof input === 'string' ? input : input.toString()
        const method = (init?.method ?? 'GET').toUpperCase()

        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse([['shadow', 'monitor']])
        }
        if (url === '/api/v1/admin/shadow/summary') {
          return jsonResponse(200, {
            data: sampleSummary(),
            meta: { requestId: 'req-summary' },
          })
        }
        if (url.startsWith('/api/v1/admin/shadow/events?')) {
          return jsonResponse(200, {
            data: [mismatchEvent, failedEvent],
            meta: {
              requestId: 'req-events',
              pagination: { page: 1, limit: 25, total: 2, totalPages: 1 },
            },
          })
        }
        if (url === `/api/v1/admin/shadow/events/${EVT_2_ID}` && method === 'GET') {
          return jsonResponse(200, {
            data: failedEvent,
            meta: { requestId: 'req-detail' },
          })
        }
        if (
          url === `/api/v1/admin/shadow/events/${EVT_2_ID}/retry` &&
          method === 'POST'
        ) {
          retryCalled = true
          failedEvent = {
            ...failedEvent,
            status: 'PENDING',
            errorCode: null,
            errorSummary: null,
          }
          return jsonResponse(200, {
            data: failedEvent,
            meta: { requestId: 'req-retry' },
          })
        }
        return jsonResponse(404, {
          error: { code: 'NOT_FOUND', message: `Unexpected ${method} ${url}` },
          meta: { requestId: 'req-404' },
        })
      },
    )

    render(<App initialEntries={['/admin/shadow']} />)

    expect(await screen.findByText(/Monitoring Shadow Testing/i)).toBeTruthy()
    expect(await screen.findByText('Sebagian / Pilot')).toBeTruthy()
    expect(screen.getByText('Belum Ditangkap')).toBeTruthy()
    expect(screen.getByText('Berbeda (Mismatch)')).toBeTruthy()
    expect(screen.getByText(/DEPENDENCY_TIMEOUT/i)).toBeTruthy()

    // Lookup FAILED event by UUID
    await user.type(
      screen.getByLabelText(/Telusuri Event via ID/i),
      EVT_2_ID,
    )
    await user.click(
      screen.getByRole('button', { name: /Buka Detail Event/i }),
    )

    expect(
      await screen.findByText(/Target shadow DB timeout saat replay\./i),
    ).toBeTruthy()

    // Trigger retry on FAILED event
    await user.click(
      screen.getByRole('button', { name: /Jadwalkan Retry Event/i }),
    )
    await waitFor(() => expect(retryCalled).toBe(true))
    expect(
      await screen.findByText(/Event Dijadwalkan Ulang ke Antrean PENDING/i),
    ).toBeTruthy()
  })

  it('denies access when user lacks shadow:monitor permission or full group scope', async () => {
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input: RequestInfo | URL) => {
        const url = typeof input === 'string' ? input : input.toString()
        if (url.endsWith('/health/ready')) return readyResponse()
        if (url.endsWith('/api/v1/auth/me')) return authMeResponse()
        if (url.endsWith('/api/v1/access/me')) {
          return accessMeResponse([['student', 'view']], ['PUTRA'])
        }
        return jsonResponse(403, {
          error: { code: 'FORBIDDEN', message: 'Akses ditolak.' },
          meta: { requestId: 'req-403' },
        })
      },
    )

    render(<App initialEntries={['/admin/shadow']} />)

    expect(
      await screen.findByText(/Akses Monitoring Shadow Ditolak/i),
    ).toBeTruthy()
  })
})
