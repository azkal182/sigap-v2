import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import { fetchStudentHistory, type StudentHistoryEvent } from '../api/students'

export type StudentHistoryStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'not-found'
  | 'error'

interface StudentHistorySnapshot {
  status: StudentHistoryStatus
  events: StudentHistoryEvent[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function createEmptyPagination(page: number, limit: number): ApiPaginationMeta {
  return {
    page,
    limit,
    total: 0,
    totalPages: 0,
  }
}

function createEmptySnapshot(
  status: StudentHistoryStatus,
  page: number,
  limit: number,
): StudentHistorySnapshot {
  return {
    status,
    events: [],
    pagination: createEmptyPagination(page, limit),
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
): Promise<StudentHistorySnapshot | 'unauthenticated' | null> {
  try {
    const result = await fetchStudentHistory(
      studentId,
      { page, limit },
      signal,
    )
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
    if (
      signal.aborted ||
      (error instanceof DOMException && error.name === 'AbortError')
    ) {
      return null
    }
    if (error instanceof ApiClientError) {
      if (error.status === 401) {
        return 'unauthenticated'
      }
      if (error.status === 403) {
        return {
          status: 'forbidden',
          events: [],
          pagination: createEmptyPagination(page, limit),
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      if (error.status === 404) {
        return {
          status: 'not-found',
          events: [],
          pagination: createEmptyPagination(page, limit),
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        status: 'error',
        events: [],
        pagination: createEmptyPagination(page, limit),
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      events: [],
      pagination: createEmptyPagination(page, limit),
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat riwayat santri.',
    }
  }
}

export interface UseStudentHistoryResult extends StudentHistorySnapshot {
  page: number
  setPage: (page: number) => void
  retry: () => Promise<void>
}

export function useStudentHistory(
  studentId: string,
  enabled: boolean,
  pageSize = 25,
  onUnauthenticated?: () => void,
): UseStudentHistoryResult {
  const [page, setPageState] = useState(1)
  const requestKey = enabled && studentId ? `${studentId}::${page}` : ''
  const [prevStudentId, setPrevStudentId] = useState(studentId)
  const [prevRequestKey, setPrevRequestKey] = useState(requestKey)
  const [snapshot, setSnapshot] = useState<StudentHistorySnapshot>(() =>
    createEmptySnapshot(requestKey ? 'loading' : 'idle', page, pageSize),
  )

  if (prevStudentId !== studentId) {
    setPrevStudentId(studentId)
    if (page !== 1) {
      setPageState(1)
    }
  }

  const effectivePage = prevStudentId !== studentId ? 1 : page
  const effectiveKey =
    enabled && studentId ? `${studentId}::${effectivePage}` : ''

  if (prevRequestKey !== effectiveKey) {
    setPrevRequestKey(effectiveKey)
    setSnapshot(
      createEmptySnapshot(
        effectiveKey ? 'loading' : 'idle',
        effectivePage,
        pageSize,
      ),
    )
  }

  const activeControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const setPage = useCallback((nextPage: number) => {
    setPageState(Math.max(1, nextPage))
  }, [])

  const executeFetch = useCallback(async () => {
    activeControllerRef.current?.abort()
    if (!mountedRef.current || !enabled || !studentId) {
      return
    }
    const controller = new AbortController()
    activeControllerRef.current = controller
    setSnapshot(createEmptySnapshot('loading', effectivePage, pageSize))
    const next = await resolveStudentHistory(
      studentId,
      effectivePage,
      pageSize,
      controller.signal,
    )
    if (!mountedRef.current || activeControllerRef.current !== controller) {
      return
    }
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) {
      setSnapshot(next)
    }
  }, [enabled, studentId, effectivePage, pageSize])

  useEffect(() => {
    mountedRef.current = true
    if (!enabled || !studentId) {
      activeControllerRef.current?.abort()
      activeControllerRef.current = null
      return () => {
        mountedRef.current = false
      }
    }

    const controller = new AbortController()
    activeControllerRef.current = controller
    void resolveStudentHistory(
      studentId,
      effectivePage,
      pageSize,
      controller.signal,
    ).then((next) => {
      if (!mountedRef.current || activeControllerRef.current !== controller) {
        return
      }
      if (next === 'unauthenticated') {
        onUnauthenticatedRef.current?.()
        return
      }
      if (next) {
        setSnapshot(next)
      }
    })

    return () => {
      mountedRef.current = false
      activeControllerRef.current?.abort()
      activeControllerRef.current = null
    }
  }, [enabled, studentId, effectivePage, pageSize])

  return {
    ...snapshot,
    page: effectivePage,
    setPage,
    retry: executeFetch,
  }
}
