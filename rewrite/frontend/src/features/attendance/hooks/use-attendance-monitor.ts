import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  fetchAttendanceMonitor,
  type AttendanceMonitorItem,
} from '../api/attendance'

export type AttendanceMonitorStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'error'

interface MonitorSnapshot {
  status: AttendanceMonitorStatus
  items: AttendanceMonitorItem[]
  pagination: ApiPaginationMeta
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
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveMonitor(
  page: number,
  limit: number,
  signal: AbortSignal,
): Promise<MonitorSnapshot | 'unauthenticated' | null> {
  try {
    const res = await fetchAttendanceMonitor({ page, limit }, signal)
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
      errorMessage: 'Gagal memuat daftar monitoring absensi.',
    }
  }
}

export interface UseAttendanceMonitorResult extends MonitorSnapshot {
  page: number
  setPage: (page: number) => void
  retry: () => Promise<void>
}

export function useAttendanceMonitor(
  enabled: boolean,
  pageSize = 25,
  onUnauthenticated?: () => void,
): UseAttendanceMonitorResult {
  const [page, setPageState] = useState(1)
  const requestKey = enabled ? `${page}` : ''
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
    const next = await resolveMonitor(page, pageSize, controller.signal)
    if (!mountedRef.current || controllerRef.current !== controller) return
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) setSnapshot(next)
  }, [enabled, page, pageSize])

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
    void resolveMonitor(page, pageSize, controller.signal).then((next) => {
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
  }, [enabled, page, pageSize])

  const setPage = useCallback((nextPage: number) => {
    setPageState(Math.max(1, nextPage))
  }, [])

  return {
    ...snapshot,
    page,
    setPage,
    retry,
  }
}
