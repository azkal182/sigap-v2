import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  fetchAttendanceMonitor,
  type AttendanceMonitorItem,
  type AttendanceMonitorState,
  type AttendanceMonitorSummary,
} from '../api/attendance'

export type AttendanceMonitorStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'error'

export type MonitorStateFilter = '' | AttendanceMonitorState

interface MonitorSnapshot {
  status: AttendanceMonitorStatus
  items: AttendanceMonitorItem[]
  pagination: ApiPaginationMeta
  summary: AttendanceMonitorSummary | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function emptyPagination(page: number, limit: number): ApiPaginationMeta {
  return { page, limit, total: 0, totalPages: 0 }
}

function emptySnapshot(
  status: AttendanceMonitorStatus,
  page: number,
  limit: number,
): MonitorSnapshot {
  return {
    status,
    items: [],
    pagination: emptyPagination(page, limit),
    summary: null,
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveMonitor(
  page: number,
  limit: number,
  stateFilter: MonitorStateFilter,
  search: string,
  signal: AbortSignal,
): Promise<MonitorSnapshot | 'unauthenticated' | null> {
  try {
    const res = await fetchAttendanceMonitor(
      {
        page,
        limit,
        state: stateFilter || undefined,
        search: search || undefined,
      },
      signal,
    )
    if (signal.aborted) return null
    return {
      status: 'ready',
      items: res.items,
      pagination: res.pagination,
      summary: res.summary,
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
      errorMessage: 'Gagal memuat daftar monitoring absensi.',
    }
  }
}

export interface UseAttendanceMonitorResult extends MonitorSnapshot {
  page: number
  stateFilter: MonitorStateFilter
  search: string
  setPage: (page: number) => void
  applyFilters: (nextState: MonitorStateFilter, nextSearch: string) => void
  resetFilters: () => void
  retry: () => Promise<void>
}

export function useAttendanceMonitor(
  enabled: boolean,
  pageSize = 25,
  onUnauthenticated?: () => void,
): UseAttendanceMonitorResult {
  const [page, setPageState] = useState(1)
  const [stateFilter, setStateFilter] = useState<MonitorStateFilter>('')
  const [search, setSearch] = useState('')
  const requestKey = enabled ? `${page}|${stateFilter}|${search}` : ''
  const [prevKey, setPrevKey] = useState(requestKey)
  const [snapshot, setSnapshot] = useState<MonitorSnapshot>(() =>
    emptySnapshot(enabled ? 'loading' : 'idle', 1, pageSize),
  )

  if (prevKey !== requestKey) {
    setPrevKey(requestKey)
    setSnapshot(emptySnapshot(enabled ? 'loading' : 'idle', page, pageSize))
  }

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const retry = useCallback(async () => {
    controllerRef.current?.abort()
    if (!mountedRef.current || !enabled) return
    const controller = new AbortController()
    controllerRef.current = controller
    setSnapshot(emptySnapshot('loading', page, pageSize))
    const next = await resolveMonitor(
      page,
      pageSize,
      stateFilter,
      search,
      controller.signal,
    )
    if (!mountedRef.current || controllerRef.current !== controller) return
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) setSnapshot(next)
  }, [enabled, page, pageSize, search, stateFilter])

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
    void resolveMonitor(
      page,
      pageSize,
      stateFilter,
      search,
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
  }, [enabled, page, pageSize, search, stateFilter])

  const setPage = useCallback((nextPage: number) => {
    setPageState(Math.max(1, nextPage))
  }, [])

  const applyFilters = useCallback(
    (nextState: MonitorStateFilter, nextSearch: string) => {
      setStateFilter(nextState)
      setSearch(nextSearch)
      setPageState(1)
    },
    [],
  )

  const resetFilters = useCallback(() => {
    setStateFilter('')
    setSearch('')
    setPageState(1)
  }, [])

  return {
    ...snapshot,
    page,
    stateFilter,
    search,
    setPage,
    applyFilters,
    resetFilters,
    retry,
  }
}
