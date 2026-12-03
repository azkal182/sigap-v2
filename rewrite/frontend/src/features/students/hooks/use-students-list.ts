import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  fetchStudentsList,
  type Student,
  type StudentListQuery,
  type StudentStatus,
} from '../api/students'

export type StudentsQueryStatus =
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'unauthenticated'
  | 'error'

export interface UseStudentsListResult {
  status: StudentsQueryStatus
  students: Student[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  page: number
  limit: number
  search: string
  statusFilter: '' | StudentStatus
  dormitoryId: string
  setPage: (page: number) => void
  applyFilters: (filters: {
    search: string
    status: '' | StudentStatus
    dormitoryId?: string
  }) => void
  resetFilters: () => void
  retry: () => Promise<void>
}

const DEFAULT_PAGINATION: ApiPaginationMeta = {
  page: 1,
  limit: 25,
  total: 0,
  totalPages: 0,
}

interface StudentsListSnapshot {
  status: StudentsQueryStatus
  students: Student[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function createLoadingSnapshot(limit: number): StudentsListSnapshot {
  return {
    status: 'loading',
    students: [],
    pagination: { ...DEFAULT_PAGINATION, limit },
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveStudentsListSnapshot(
  query: StudentListQuery,
  signal: AbortSignal,
): Promise<StudentsListSnapshot | null> {
  try {
    const result = await fetchStudentsList(query, signal)
    if (signal.aborted) {
      return null
    }
    return {
      status: 'ready',
      students: result.items,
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
          students: [],
          pagination: DEFAULT_PAGINATION,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      if (error.status === 403) {
        return {
          status: 'forbidden',
          students: [],
          pagination: DEFAULT_PAGINATION,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        status: 'error',
        students: [],
        pagination: DEFAULT_PAGINATION,
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      students: [],
      pagination: DEFAULT_PAGINATION,
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat daftar santri.',
    }
  }
}

export function useStudentsList(
  initialLimit = 25,
  onUnauthenticated?: () => void,
  initialStatus: '' | StudentStatus = '',
): UseStudentsListResult {
  const [page, setPageState] = useState(1)
  const [limit] = useState(initialLimit)
  const [search, setSearch] = useState('')
  const [statusFilter, setStatusFilter] =
    useState<'' | StudentStatus>(initialStatus)
  const [dormitoryId, setDormitoryId] = useState('')

  const query = useMemo<StudentListQuery>(
    () => ({
      page,
      limit,
      ...(search.trim() ? { search: search.trim() } : {}),
      ...(statusFilter ? { status: statusFilter } : {}),
      ...(dormitoryId.trim() ? { dormitoryId: dormitoryId.trim() } : {}),
    }),
    [page, limit, search, statusFilter, dormitoryId],
  )

  const queryKey = JSON.stringify([
    query.page,
    query.limit,
    query.search ?? '',
    query.status ?? '',
    query.dormitoryId ?? '',
  ])

  const [prevQueryKey, setPrevQueryKey] = useState(queryKey)
  const [snapshot, setSnapshot] = useState<StudentsListSnapshot>(() =>
    createLoadingSnapshot(initialLimit),
  )

  if (prevQueryKey !== queryKey) {
    setPrevQueryKey(queryKey)
    setSnapshot(createLoadingSnapshot(limit))
  }

  const activeControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const executeFetch = useCallback(
    async (currentQuery: StudentListQuery) => {
      activeControllerRef.current?.abort()
      if (!mountedRef.current) {
        return
      }
      const controller = new AbortController()
      activeControllerRef.current = controller
      setSnapshot(createLoadingSnapshot(currentQuery.limit ?? limit))
      const next = await resolveStudentsListSnapshot(
        currentQuery,
        controller.signal,
      )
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
    },
    [limit],
  )

  useEffect(() => {
    mountedRef.current = true
    const controller = new AbortController()
    activeControllerRef.current = controller
    void resolveStudentsListSnapshot(query, controller.signal).then((next) => {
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

  const applyFilters = useCallback(
    (filters: {
      search: string
      status: '' | StudentStatus
      dormitoryId?: string
    }) => {
      setPageState(1)
      setSearch(filters.search.trim())
      setStatusFilter(filters.status)
      setDormitoryId(filters.dormitoryId?.trim() ?? '')
    },
    [],
  )

  const resetFilters = useCallback(() => {
    setPageState(1)
    setSearch('')
    setStatusFilter('')
    setDormitoryId('')
  }, [])

  const retry = useCallback(async () => {
    await executeFetch(query)
  }, [executeFetch, query])

  return {
    status: snapshot.status,
    students: snapshot.students,
    pagination: snapshot.pagination,
    requestId: snapshot.requestId,
    errorCode: snapshot.errorCode,
    errorMessage: snapshot.errorMessage,
    page,
    limit,
    search,
    statusFilter,
    dormitoryId,
    setPage,
    applyFilters,
    resetFilters,
    retry,
  }
}
