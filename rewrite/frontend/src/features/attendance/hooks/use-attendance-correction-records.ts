import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  fetchCorrectionRecords,
  type AttendanceCorrectionRecord,
} from '../api/attendance'

export type CorrectionRecordsStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'not-found'
  | 'error'

interface CorrectionSnapshot {
  status: CorrectionRecordsStatus
  records: AttendanceCorrectionRecord[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function emptyPagination(page: number, limit: number): ApiPaginationMeta {
  return { page, limit, total: 0, totalPages: 0 }
}

function emptySnapshot(
  status: CorrectionRecordsStatus,
  page: number,
  limit: number,
): CorrectionSnapshot {
  return {
    status,
    records: [],
    pagination: emptyPagination(page, limit),
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveCorrectionRecords(
  classId: string,
  date: string,
  page: number,
  limit: number,
  signal: AbortSignal,
): Promise<CorrectionSnapshot | 'unauthenticated' | null> {
  try {
    const res = await fetchCorrectionRecords(
      { classId, date, page, limit },
      signal,
    )
    if (signal.aborted) return null
    return {
      status: 'ready',
      records: res.items,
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
      errorMessage: 'Gagal memuat data koreksi absensi.',
    }
  }
}

export interface UseAttendanceCorrectionRecordsResult
  extends CorrectionSnapshot {
  classId: string
  date: string
  page: number
  setPage: (page: number) => void
  applyQuery: (classId: string, date: string) => void
  reload: () => Promise<void>
}

export function useAttendanceCorrectionRecords(
  initialClassId: string,
  initialDate: string,
  enabled: boolean,
  pageSize = 25,
  onUnauthenticated?: () => void,
): UseAttendanceCorrectionRecordsResult {
  const [query, setQuery] = useState({
    classId: initialClassId,
    date: initialDate,
    page: 1,
  })
  const active = enabled && Boolean(query.classId) && Boolean(query.date)
  const requestKey = active
    ? `${query.classId}::${query.date}::${query.page}`
    : ''
  const [prevKey, setPrevKey] = useState(requestKey)
  const [snapshot, setSnapshot] = useState<CorrectionSnapshot>(() =>
    emptySnapshot(active ? 'loading' : 'idle', 1, pageSize),
  )

  if (prevKey !== requestKey) {
    setPrevKey(requestKey)
    setSnapshot(emptySnapshot(active ? 'loading' : 'idle', query.page, pageSize))
  }

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const reload = useCallback(async () => {
    controllerRef.current?.abort()
    if (!mountedRef.current || !active) return
    const controller = new AbortController()
    controllerRef.current = controller
    setSnapshot(emptySnapshot('loading', query.page, pageSize))
    const next = await resolveCorrectionRecords(
      query.classId,
      query.date,
      query.page,
      pageSize,
      controller.signal,
    )
    if (!mountedRef.current || controllerRef.current !== controller) return
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) setSnapshot(next)
  }, [active, query.classId, query.date, query.page, pageSize])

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
    void resolveCorrectionRecords(
      query.classId,
      query.date,
      query.page,
      pageSize,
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
  }, [active, query.classId, query.date, query.page, pageSize])

  const setPage = useCallback((nextPage: number) => {
    setQuery((prev) => ({ ...prev, page: Math.max(1, nextPage) }))
  }, [])

  const applyQuery = useCallback((classId: string, date: string) => {
    setQuery({ classId, date, page: 1 })
  }, [])

  return {
    ...snapshot,
    classId: query.classId,
    date: query.date,
    page: query.page,
    setPage,
    applyQuery,
    reload,
  }
}
