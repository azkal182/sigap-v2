import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  fetchStudentAttendanceHistory,
  type StudentAttendanceHistoryItem,
} from '../api/attendance'

export type StudentAttendanceHistoryStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'not-found'
  | 'error'

interface HistorySnapshot {
  status: StudentAttendanceHistoryStatus
  items: StudentAttendanceHistoryItem[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function emptyPagination(page: number, limit: number): ApiPaginationMeta {
  return { page, limit, total: 0, totalPages: 0 }
}

function emptySnapshot(
  status: StudentAttendanceHistoryStatus,
  page: number,
  limit: number,
): HistorySnapshot {
  return {
    status,
    items: [],
    pagination: emptyPagination(page, limit),
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveStudentHistory(
  studentId: string,
  page: number,
  limit: number,
  signal: AbortSignal,
): Promise<HistorySnapshot | 'unauthenticated' | null> {
  try {
    const res = await fetchStudentAttendanceHistory(
      studentId,
      { page, limit },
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
      if (error.status === 404) {
        return {
          ...emptySnapshot('not-found', page, limit),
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
      errorMessage: 'Gagal memuat riwayat absensi santri.',
    }
  }
}

export interface UseStudentAttendanceHistoryResult extends HistorySnapshot {
  page: number
  setPage: (page: number) => void
  retry: () => Promise<void>
}

export function useStudentAttendanceHistory(
  studentId: string,
  enabled: boolean,
  pageSize = 25,
  onUnauthenticated?: () => void,
): UseStudentAttendanceHistoryResult {
  const [pageState, setPageState] = useState({ studentId, page: 1 })
  const page = pageState.studentId === studentId ? pageState.page : 1
  const active = enabled && Boolean(studentId)
  const requestKey = active ? `${studentId}::${page}` : ''
  const [prevKey, setPrevKey] = useState(requestKey)
  const [snapshot, setSnapshot] = useState<HistorySnapshot>(() =>
    emptySnapshot(active ? 'loading' : 'idle', 1, pageSize),
  )

  if (prevKey !== requestKey) {
    setPrevKey(requestKey)
    setSnapshot(emptySnapshot(active ? 'loading' : 'idle', page, pageSize))
  }

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const retry = useCallback(async () => {
    controllerRef.current?.abort()
    if (!mountedRef.current || !active) return
    const controller = new AbortController()
    controllerRef.current = controller
    setSnapshot(emptySnapshot('loading', page, pageSize))
    const next = await resolveStudentHistory(
      studentId,
      page,
      pageSize,
      controller.signal,
    )
    if (!mountedRef.current || controllerRef.current !== controller) return
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) setSnapshot(next)
  }, [active, studentId, page, pageSize])

  useEffect(() => {
    mountedRef.current = true
    if (!active) {
      controllerRef.current?.abort()
      controllerRef.current = null
      return () => {
        mountedRef.current = false
      }
    }
    const controller = new AbortController()
    controllerRef.current = controller
    void resolveStudentHistory(studentId, page, pageSize, controller.signal).then(
      (next) => {
        if (!mountedRef.current || controllerRef.current !== controller) return
        if (next === 'unauthenticated') {
          onUnauthenticatedRef.current?.()
          return
        }
        if (next) setSnapshot(next)
      },
    )
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
      controllerRef.current = null
    }
  }, [active, studentId, page, pageSize])

  const setPage = useCallback(
    (nextPage: number) => {
      setPageState({ studentId, page: Math.max(1, nextPage) })
    },
    [studentId],
  )

  return {
    ...snapshot,
    page,
    setPage,
    retry,
  }
}
