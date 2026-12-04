import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  fetchScheduleReconciliation,
  type ScheduleReconciliationItem,
} from '../api/teaching'

export type ScheduleReconciliationStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'error'

interface ReconciliationSnapshot {
  status: ScheduleReconciliationStatus
  items: ScheduleReconciliationItem[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function emptyPagination(page: number, limit: number): ApiPaginationMeta {
  return { page, limit, total: 0, totalPages: 0 }
}

function emptySnapshot(
  status: ScheduleReconciliationStatus,
  page: number,
  limit: number,
): ReconciliationSnapshot {
  return {
    status,
    items: [],
    pagination: emptyPagination(page, limit),
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveScheduleReconciliation(
  page: number,
  limit: number,
  search: string,
  signal: AbortSignal,
): Promise<ReconciliationSnapshot | 'unauthenticated' | null> {
  try {
    const res = await fetchScheduleReconciliation(
      {
        page,
        limit,
        ...(search.trim() ? { search: search.trim() } : {}),
      },
      signal,
    )
    if (signal.aborted) return null
    return {
      status: 'ready',
      items: res.items,
      pagination: res.pagination,
      requestId: res.requestId || null,
      errorCode: null,
      errorMessage: null,
    }
  } catch (error) {
    if (
      signal.aborted ||
      (error instanceof DOMException && error.name === 'AbortError')
    ) {
      return null
    }
    if (error instanceof ApiClientError) {
      if (error.status === 401) return 'unauthenticated'
      if (error.status === 403) {
        return {
          ...emptySnapshot('forbidden', page, limit),
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        ...emptySnapshot('error', page, limit),
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      ...emptySnapshot('error', page, limit),
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat daftar rekonsiliasi jadwal.',
    }
  }
}

export interface UseScheduleReconciliationResult
  extends ReconciliationSnapshot {
  page: number
  search: string
  setPage: (page: number) => void
  applySearch: (search: string) => void
  resetSearch: () => void
  retry: () => Promise<void>
}

export function useScheduleReconciliation(
  enabled: boolean,
  pageSize = 25,
  onUnauthenticated?: () => void,
): UseScheduleReconciliationResult {
  const [query, setQuery] = useState({ page: 1, search: '' })
  const requestKey = enabled ? `${query.page}::${query.search}` : ''
  const [prevKey, setPrevKey] = useState(requestKey)
  const [snapshot, setSnapshot] = useState<ReconciliationSnapshot>(() =>
    emptySnapshot(enabled ? 'loading' : 'idle', 1, pageSize),
  )

  if (prevKey !== requestKey) {
    setPrevKey(requestKey)
    setSnapshot(
      emptySnapshot(enabled ? 'loading' : 'idle', query.page, pageSize),
    )
  }

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const executeFetch = useCallback(async () => {
    controllerRef.current?.abort()
    if (!mountedRef.current || !enabled) return
    const controller = new AbortController()
    controllerRef.current = controller
    setSnapshot(emptySnapshot('loading', query.page, pageSize))
    const next = await resolveScheduleReconciliation(
      query.page,
      pageSize,
      query.search,
      controller.signal,
    )
    if (!mountedRef.current || controllerRef.current !== controller) return
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) setSnapshot(next)
  }, [enabled, query.page, query.search, pageSize])

  useEffect(() => {
    mountedRef.current = true
    if (!enabled) {
      controllerRef.current?.abort()
      controllerRef.current = null
      return () => {
        mountedRef.current = false
      }
    }
    const controller = new AbortController()
    controllerRef.current = controller
    void resolveScheduleReconciliation(
      query.page,
      pageSize,
      query.search,
      controller.signal,
    ).then((next) => {
      if (!mountedRef.current || controllerRef.current !== controller) return
      if (next === 'unauthenticated') {
        onUnauthenticatedRef.current?.()
        return
      }
      if (next) setSnapshot(next)
    })
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
      controllerRef.current = null
    }
  }, [enabled, query.page, query.search, pageSize])

  const setPage = useCallback((nextPage: number) => {
    setQuery((prev) => ({ ...prev, page: Math.max(1, nextPage) }))
  }, [])

  const applySearch = useCallback((nextSearch: string) => {
    setQuery({ page: 1, search: nextSearch.trim() })
  }, [])

  const resetSearch = useCallback(() => {
    setQuery({ page: 1, search: '' })
  }, [])

  return {
    ...snapshot,
    page: query.page,
    search: query.search,
    setPage,
    applySearch,
    resetSearch,
    retry: executeFetch,
  }
}
