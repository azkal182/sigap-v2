import {
  ApiClientError,
  apiRequest,
  type ApiPaginationMeta,
  type ApiSuccessEnvelope,
} from '@/lib/api-client'
import type { components, operations } from '@/lib/api.generated'

export type ShadowExecutionStatus =
  components['schemas']['ShadowExecutionStatus']
export type ShadowComparisonStatus =
  components['schemas']['ShadowComparisonStatus']
export type ShadowCoverageState = components['schemas']['ShadowCoverageState']
export type ShadowEventItem = components['schemas']['ShadowEvent']
export type ShadowDomainSummary = components['schemas']['ShadowDomainSummary']
export type ShadowSummaryData = components['schemas']['ShadowSummaryData']
export type ShadowEventsListQuery = NonNullable<
  operations['listShadowEvents']['parameters']['query']
>

export interface PaginatedShadowEvents {
  items: ShadowEventItem[]
  pagination: ApiPaginationMeta
  requestId: string
}

const VALID_EXECUTION_STATUSES = new Set<ShadowExecutionStatus>([
  'PENDING',
  'PROCESSING',
  'SUCCEEDED',
  'FAILED',
])
const VALID_COMPARISON_STATUSES = new Set<ShadowComparisonStatus>([
  'MATCH',
  'MISMATCH',
  'UNCOMPARED',
  'INTENTIONAL_DIFF',
])
const VALID_COVERAGE_STATES = new Set<ShadowCoverageState>([
  'CAPTURED',
  'PARTIAL',
  'NOT_CAPTURED',
])

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonNegativeInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string'
}

function parseShadowEvent(raw: unknown, requestId: string): ShadowEventItem {
  if (
    !isObject(raw) ||
    typeof raw.id !== 'string' ||
    !raw.id ||
    typeof raw.domain !== 'string' ||
    !raw.domain ||
    typeof raw.eventType !== 'string' ||
    !raw.eventType ||
    typeof raw.sourceSnapshotId !== 'string' ||
    typeof raw.sourceVersion !== 'string' ||
    typeof raw.status !== 'string' ||
    !VALID_EXECUTION_STATUSES.has(raw.status as ShadowExecutionStatus) ||
    typeof raw.comparisonStatus !== 'string' ||
    !VALID_COMPARISON_STATUSES.has(
      raw.comparisonStatus as ShadowComparisonStatus,
    ) ||
    !isNonNegativeInt(raw.attempts) ||
    typeof raw.occurredAt !== 'string' ||
    typeof raw.receivedAt !== 'string' ||
    !isNullableString(raw.processedAt) ||
    !isNullableString(raw.nextRetryAt) ||
    !isNullableString(raw.errorCode) ||
    !isNullableString(raw.errorSummary) ||
    !isNonNegativeInt(raw.comparedCount) ||
    !isNonNegativeInt(raw.mismatchCount) ||
    !isNullableString(raw.workerId)
  ) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format data event shadow dari server tidak valid.',
      requestId,
    })
  }
  return {
    id: raw.id,
    domain: raw.domain,
    eventType: raw.eventType,
    sourceSnapshotId: raw.sourceSnapshotId,
    sourceVersion: raw.sourceVersion,
    status: raw.status as ShadowExecutionStatus,
    comparisonStatus: raw.comparisonStatus as ShadowComparisonStatus,
    attempts: raw.attempts,
    occurredAt: raw.occurredAt,
    receivedAt: raw.receivedAt,
    processedAt: raw.processedAt,
    nextRetryAt: raw.nextRetryAt,
    errorCode: raw.errorCode,
    errorSummary: raw.errorSummary,
    comparedCount: raw.comparedCount,
    mismatchCount: raw.mismatchCount,
    workerId: raw.workerId,
  }
}

function parseDomainSummary(
  raw: unknown,
  requestId: string,
): ShadowDomainSummary {
  if (
    !isObject(raw) ||
    typeof raw.domain !== 'string' ||
    !raw.domain ||
    typeof raw.coverageState !== 'string' ||
    !VALID_COVERAGE_STATES.has(raw.coverageState as ShadowCoverageState) ||
    !isNullableString(raw.sourceSnapshotId) ||
    !isNullableString(raw.lastProcessedAt) ||
    typeof raw.notes !== 'string' ||
    !isNonNegativeInt(raw.totalEvents) ||
    !isNonNegativeInt(raw.pending) ||
    !isNonNegativeInt(raw.processing) ||
    !isNonNegativeInt(raw.succeeded) ||
    !isNonNegativeInt(raw.failed) ||
    !isNonNegativeInt(raw.matched) ||
    !isNonNegativeInt(raw.mismatched) ||
    !isNonNegativeInt(raw.uncompared) ||
    !isNonNegativeInt(raw.intentionalDiff)
  ) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format ringkasan domain shadow dari server tidak valid.',
      requestId,
    })
  }
  return {
    domain: raw.domain,
    coverageState: raw.coverageState as ShadowCoverageState,
    sourceSnapshotId: raw.sourceSnapshotId,
    lastProcessedAt: raw.lastProcessedAt,
    notes: raw.notes,
    totalEvents: raw.totalEvents,
    pending: raw.pending,
    processing: raw.processing,
    succeeded: raw.succeeded,
    failed: raw.failed,
    matched: raw.matched,
    mismatched: raw.mismatched,
    uncompared: raw.uncompared,
    intentionalDiff: raw.intentionalDiff,
  }
}

function parseShadowSummary(
  raw: unknown,
  requestId: string,
): ShadowSummaryData {
  if (
    !isObject(raw) ||
    !isObject(raw.totals) ||
    !isObject(raw.comparisons) ||
    !isNonNegativeInt(raw.totals.total) ||
    !isNonNegativeInt(raw.totals.pending) ||
    !isNonNegativeInt(raw.totals.processing) ||
    !isNonNegativeInt(raw.totals.succeeded) ||
    !isNonNegativeInt(raw.totals.failed) ||
    !isNonNegativeInt(raw.comparisons.matched) ||
    !isNonNegativeInt(raw.comparisons.mismatched) ||
    !isNonNegativeInt(raw.comparisons.uncompared) ||
    !isNonNegativeInt(raw.comparisons.intentionalDiff) ||
    !isNullableString(raw.oldestPendingAt) ||
    !(
      raw.oldestPendingAgeSeconds === null ||
      isNonNegativeInt(raw.oldestPendingAgeSeconds)
    ) ||
    !isNullableString(raw.lastProcessedAt) ||
    !isNullableString(raw.latestSourceSnapshotId) ||
    !Array.isArray(raw.domains)
  ) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Format ringkasan monitoring shadow dari server tidak valid.',
      requestId,
    })
  }
  return {
    totals: {
      total: raw.totals.total,
      pending: raw.totals.pending,
      processing: raw.totals.processing,
      succeeded: raw.totals.succeeded,
      failed: raw.totals.failed,
    },
    comparisons: {
      matched: raw.comparisons.matched,
      mismatched: raw.comparisons.mismatched,
      uncompared: raw.comparisons.uncompared,
      intentionalDiff: raw.comparisons.intentionalDiff,
    },
    oldestPendingAt: raw.oldestPendingAt,
    oldestPendingAgeSeconds: raw.oldestPendingAgeSeconds,
    lastProcessedAt: raw.lastProcessedAt,
    latestSourceSnapshotId: raw.latestSourceSnapshotId,
    domains: raw.domains.map((item) => parseDomainSummary(item, requestId)),
  }
}

function parsePagination(
  raw: ApiPaginationMeta | undefined,
  requestId: string,
): ApiPaginationMeta {
  if (
    !raw ||
    !isNonNegativeInt(raw.page) ||
    raw.page < 1 ||
    !isNonNegativeInt(raw.limit) ||
    raw.limit < 1 ||
    !isNonNegativeInt(raw.total) ||
    !isNonNegativeInt(raw.totalPages)
  ) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Metadata paginasi event shadow dari server tidak valid.',
      requestId,
    })
  }
  return raw
}

export async function fetchShadowSummary(
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<ShadowSummaryData>> {
  const response = await apiRequest<unknown>('/api/v1/admin/shadow/summary', {
    method: 'GET',
    signal,
  })
  return {
    data: parseShadowSummary(response.data, response.meta.requestId),
    meta: response.meta,
  }
}

export async function fetchShadowEventsList(
  query: ShadowEventsListQuery,
  signal?: AbortSignal,
): Promise<PaginatedShadowEvents> {
  const params = new URLSearchParams()
  if (query.page !== undefined) params.set('page', String(query.page))
  if (query.limit !== undefined) params.set('limit', String(query.limit))
  if (query.domain) params.set('domain', query.domain)
  if (query.status) params.set('status', query.status)
  if (query.comparisonStatus) {
    params.set('comparisonStatus', query.comparisonStatus)
  }
  if (query.eventType) params.set('eventType', query.eventType)
  if (query.from) params.set('from', query.from)
  if (query.to) params.set('to', query.to)

  const qs = params.toString()
  const response = await apiRequest<unknown>(
    qs ? `/api/v1/admin/shadow/events?${qs}` : '/api/v1/admin/shadow/events',
    { method: 'GET', signal },
  )
  const requestId = response.meta.requestId
  if (!Array.isArray(response.data)) {
    throw new ApiClientError({
      status: 502,
      code: 'INVALID_RESPONSE',
      message: 'Daftar event shadow dari server tidak valid.',
      requestId,
    })
  }
  return {
    items: response.data.map((item) => parseShadowEvent(item, requestId)),
    pagination: parsePagination(response.meta.pagination, requestId),
    requestId,
  }
}

export async function fetchShadowEventDetail(
  eventId: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<ShadowEventItem>> {
  const response = await apiRequest<unknown>(
    `/api/v1/admin/shadow/events/${encodeURIComponent(eventId)}`,
    { method: 'GET', signal },
  )
  return {
    data: parseShadowEvent(response.data, response.meta.requestId),
    meta: response.meta,
  }
}

export async function retryShadowEvent(
  eventId: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<ShadowEventItem>> {
  const response = await apiRequest<unknown>(
    `/api/v1/admin/shadow/events/${encodeURIComponent(eventId)}/retry`,
    { method: 'POST', signal },
  )
  return {
    data: parseShadowEvent(response.data, response.meta.requestId),
    meta: response.meta,
  }
}
