import {
  ApiClientError,
  type ApiPaginationMeta,
  type ApiSuccessEnvelope,
  apiRequest,
} from '@/lib/api-client'
import type { components, operations } from '@/lib/api.generated'

export type AuditEvent = components['schemas']['AuditEvent']
export type AuditSource = AuditEvent['source']
export type AuditOutcome = AuditEvent['outcome']
export type AuditEventListQuery = NonNullable<
  operations['listAuditEvents']['parameters']['query']
>

export interface AuditEventListResult {
  items: AuditEvent[]
  pagination: ApiPaginationMeta
  requestId: string
}

const AUDIT_SOURCES = new Set<AuditSource>([
  'identity',
  'student',
  'access',
  'audit',
])

const AUDIT_OUTCOMES = new Set<AuditOutcome>(['success', 'denied'])

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0
}

function parseNullableString(value: unknown): string | null | undefined {
  if (value === null || value === undefined) {
    return null
  }
  return isNonEmptyString(value) ? value : undefined
}

function parseAuditEvent(value: unknown): AuditEvent | null {
  if (!isObject(value)) {
    return null
  }
  const {
    id,
    occurredAt,
    actorId,
    requestId,
    source,
    action,
    outcome,
    targetId,
  } = value

  if (
    !isNonEmptyString(id) ||
    !isNonEmptyString(occurredAt) ||
    !isNonEmptyString(requestId) ||
    !isNonEmptyString(action) ||
    typeof source !== 'string' ||
    !AUDIT_SOURCES.has(source as AuditSource) ||
    typeof outcome !== 'string' ||
    !AUDIT_OUTCOMES.has(outcome as AuditOutcome)
  ) {
    return null
  }

  const parsedActorId = parseNullableString(actorId)
  const parsedTargetId = parseNullableString(targetId)
  if (parsedActorId === undefined || parsedTargetId === undefined) {
    return null
  }

  return {
    id,
    occurredAt,
    actorId: parsedActorId,
    requestId,
    source: source as AuditSource,
    action,
    outcome: outcome as AuditOutcome,
    targetId: parsedTargetId,
  }
}

export function buildAuditEventsQueryPath(query: AuditEventListQuery): string {
  const params = new URLSearchParams()
  if (query.page !== undefined) {
    params.set('page', String(query.page))
  }
  if (query.limit !== undefined) {
    params.set('limit', String(query.limit))
  }
  if (query.actorId && query.actorId.trim().length > 0) {
    params.set('actorId', query.actorId.trim())
  }
  if (query.targetId && query.targetId.trim().length > 0) {
    params.set('targetId', query.targetId.trim())
  }
  if (query.action && query.action.trim().length > 0) {
    params.set('action', query.action.trim())
  }
  if (query.outcome) {
    params.set('outcome', query.outcome)
  }
  if (query.from && query.from.trim().length > 0) {
    params.set('from', query.from.trim())
  }
  if (query.to && query.to.trim().length > 0) {
    params.set('to', query.to.trim())
  }
  const serialized = params.toString()
  return serialized
    ? `/api/v1/audit-events?${serialized}`
    : '/api/v1/audit-events'
}

export async function fetchAuditEventsList(
  query: AuditEventListQuery,
  signal?: AbortSignal,
): Promise<AuditEventListResult> {
  const path = buildAuditEventsQueryPath(query)
  const response = await apiRequest<unknown>(path, {
    method: 'GET',
    signal,
  })
  if (!Array.isArray(response.data) || !response.meta.pagination) {
    throw new ApiClientError({
      status: 500,
      code: 'INVALID_RESPONSE',
      message: 'Format daftar event audit dari server tidak valid.',
      requestId: response.meta.requestId || null,
    })
  }
  const items: AuditEvent[] = []
  for (const item of response.data) {
    const parsed = parseAuditEvent(item)
    if (!parsed) {
      throw new ApiClientError({
        status: 500,
        code: 'INVALID_RESPONSE',
        message: 'Data event audit dari server tidak sesuai kontrak.',
        requestId: response.meta.requestId || null,
      })
    }
    items.push(parsed)
  }
  return {
    items,
    pagination: response.meta.pagination,
    requestId: response.meta.requestId,
  }
}

export async function fetchAuditEventDetail(
  eventId: string,
  signal?: AbortSignal,
): Promise<ApiSuccessEnvelope<AuditEvent>> {
  const response = await apiRequest<unknown>(
    `/api/v1/audit-events/${encodeURIComponent(eventId)}`,
    {
      method: 'GET',
      signal,
    },
  )
  const parsed = parseAuditEvent(response.data)
  if (!parsed) {
    throw new ApiClientError({
      status: 500,
      code: 'INVALID_RESPONSE',
      message: 'Format detail event audit dari server tidak valid.',
      requestId: response.meta.requestId || null,
    })
  }
  return {
    data: parsed,
    meta: response.meta,
  }
}
