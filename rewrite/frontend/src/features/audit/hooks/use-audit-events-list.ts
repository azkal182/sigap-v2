import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  fetchAuditEventsList,
  type AuditEvent,
  type AuditEventListQuery,
  type AuditOutcome,
} from '../api/audit'

export type AuditListStatus =
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'unauthenticated'
  | 'error'

export interface AuditListFilters {
  actorId: string
  targetId: string
  action: string
  outcome: '' | AuditOutcome
  from: string
  to: string
  limit: number
}

export interface UseAuditEventsListResult {
  status: AuditListStatus
  events: AuditEvent[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  page: number
  filters: AuditListFilters
  setPage: (page: number) => void
  applyFilters: (next: AuditListFilters) => void
  resetFilters: () => void
  retry: () => Promise<void>
}

const DEFAULT_FILTERS: AuditListFilters = {
  actorId: '',
  targetId: '',
  action: '',
  outcome: '',
  from: '',
  to: '',
  limit: 25,
}

const DEFAULT_PAGINATION: ApiPaginationMeta = {
  page: 1,
  limit: 25,
  total: 0,
  totalPages: 0,
}

interface AuditListSnapshot {
  status: AuditListStatus
  events: AuditEvent[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function createLoadingSnapshot(limit: number): AuditListSnapshot {
  return {
    status: 'loading',
    events: [],
    pagination: { ...DEFAULT_PAGINATION, limit },
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveAuditListSnapshot(
  query: AuditEventListQuery,
  signal: AbortSignal,
): Promise<AuditListSnapshot | null> {
  try {
    const result = await fetchAuditEventsList(query, signal)
    if (signal.aborted) {
      return null
    }
    return {
      status: 'ready',
      events: result.items,
      pagination: result.pagination,
      requestId: result.requestId || null,
      errorCode: null,
      errorMessage: null,
    }
  } catch (error) {
    if (signal.aborted) {
      return null
    }
    if (error instanceof DOMException && error.name === 'AbortError') {
      return null
    }
    if (error instanceof ApiClientError) {
      if (error.status === 401) {
        return {
          status: 'unauthenticated',
          events: [],
          pagination: DEFAULT_PAGINATION,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      if (error.status === 403) {
        return {
          status: 'forbidden',
          events: [],
          pagination: DEFAULT_PAGINATION,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        status: 'error',
        events: [],
        pagination: DEFAULT_PAGINATION,
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      events: [],
      pagination: DEFAULT_PAGINATION,
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat daftar event audit.',
    }
  }
}

export function useAuditEventsList(
  initialLimit = 25,
  onUnauthenticated?: () => void,
): UseAuditEventsListResult {
  const [page, setPageState] = useState(1)
  const [filters, setFilters] = useState<AuditListFilters>({
    ...DEFAULT_FILTERS,
    limit: initialLimit,
  })

  const query = useMemo<AuditEventListQuery>(
    () => ({
      page,
      limit: filters.limit,
      ...(filters.actorId.trim() ? { actorId: filters.actorId.trim() } : {}),
      ...(filters.targetId.trim() ? { targetId: filters.targetId.trim() } : {}),
      ...(filters.action.trim() ? { action: filters.action.trim() } : {}),
      ...(filters.outcome ? { outcome: filters.outcome } : {}),
      ...(filters.from.trim() ? { from: filters.from.trim() } : {}),
      ...(filters.to.trim() ? { to: filters.to.trim() } : {}),
    }),
    [page, filters],
  )

  const queryKey = JSON.stringify([
    query.page,
    query.limit,
    query.actorId ?? '',
    query.targetId ?? '',
    query.action ?? '',
    query.outcome ?? '',
    query.from ?? '',
    query.to ?? '',
  ])

  const [prevQueryKey, setPrevQueryKey] = useState(queryKey)
  const [snapshot, setSnapshot] = useState<AuditListSnapshot>(() =>
    createLoadingSnapshot(initialLimit),
  )

  if (prevQueryKey !== queryKey) {
    setPrevQueryKey(queryKey)
    setSnapshot(createLoadingSnapshot(filters.limit))
  }

  const activeControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const executeFetch = useCallback(async (currentQuery: AuditEventListQuery) => {
    activeControllerRef.current?.abort()
    if (!mountedRef.current) {
      return
    }
    const controller = new AbortController()
    activeControllerRef.current = controller
    setSnapshot(createLoadingSnapshot(currentQuery.limit ?? 25))
    const next = await resolveAuditListSnapshot(currentQuery, controller.signal)
    if (
      next &&
      mountedRef.current &&
      activeControllerRef.current === controller
    ) {
      setSnapshot(next)
      if (next.status === 'unauthenticated') {
        onUnauthenticatedRef.current?.()
      }
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    const controller = new AbortController()
    activeControllerRef.current = controller
    void resolveAuditListSnapshot(query, controller.signal).then((next) => {
      if (
        next &&
        mountedRef.current &&
        activeControllerRef.current === controller
      ) {
        setSnapshot(next)
        if (next.status === 'unauthenticated') {
          onUnauthenticatedRef.current?.()
        }
      }
    })
    return () => {
      mountedRef.current = false
      activeControllerRef.current?.abort()
      activeControllerRef.current = null
    }
  }, [query])

  const setPage = useCallback((nextPage: number) => {
    if (nextPage < 1) {
      return
    }
    setPageState(nextPage)
  }, [])

  const applyFilters = useCallback((next: AuditListFilters) => {
    setPageState(1)
    setFilters({
      actorId: next.actorId.trim(),
      targetId: next.targetId.trim(),
      action: next.action.trim(),
      outcome: next.outcome,
      from: next.from.trim(),
      to: next.to.trim(),
      limit: next.limit,
    })
  }, [])

  const resetFilters = useCallback(() => {
    setPageState(1)
    setFilters({ ...DEFAULT_FILTERS, limit: initialLimit })
  }, [initialLimit])

  const retry = useCallback(async () => {
    await executeFetch(query)
  }, [executeFetch, query])

  return {
    status: snapshot.status,
    events: snapshot.events,
    pagination: snapshot.pagination,
    requestId: snapshot.requestId,
    errorCode: snapshot.errorCode,
    errorMessage: snapshot.errorMessage,
    page,
    filters,
    setPage,
    applyFilters,
    resetFilters,
    retry,
  }
}
