import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import { fetchTeachersList, type TeacherItem } from '../api/teaching'

export type TeachersListStatus = 'loading' | 'ready' | 'forbidden' | 'error'
export type TeacherActiveFilter = '' | 'true' | 'false'

interface TeachersListSnapshot {
  status: TeachersListStatus
  teachers: TeacherItem[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function emptyPagination(page: number, limit: number): ApiPaginationMeta {
  return { page, limit, total: 0, totalPages: 0 }
}

function emptySnapshot(
  status: TeachersListStatus,
  page: number,
  limit: number,
): TeachersListSnapshot {
  return {
    status,
    teachers: [],
    pagination: emptyPagination(page, limit),
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveTeachersList(
  params: {
    page: number
    limit: number
    search: string
    dormitoryId: string
    active: TeacherActiveFilter
  },
  signal: AbortSignal,
): Promise<TeachersListSnapshot | 'unauthenticated' | null> {
  try {
    const result = await fetchTeachersList(
      {
        page: params.page,
        limit: params.limit,
        ...(params.search.trim() ? { search: params.search.trim() } : {}),
        ...(params.dormitoryId ? { dormitoryId: params.dormitoryId } : {}),
        ...(params.active === 'true'
          ? { active: true }
          : params.active === 'false'
            ? { active: false }
            : {}),
      },
      signal,
    )
    if (signal.aborted) return null
    return {
      status: 'ready',
      teachers: result.items,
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
      if (error.status === 401) return 'unauthenticated'
      if (error.status === 403) {
        return {
          status: 'forbidden',
          teachers: [],
          pagination: emptyPagination(params.page, params.limit),
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        status: 'error',
        teachers: [],
        pagination: emptyPagination(params.page, params.limit),
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      teachers: [],
      pagination: emptyPagination(params.page, params.limit),
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat daftar pengajar.',
    }
  }
}

export interface UseTeachersListResult extends TeachersListSnapshot {
  page: number
  search: string
  dormitoryId: string
  activeFilter: TeacherActiveFilter
  setPage: (page: number) => void
  applyFilters: (filters: {
    search: string
    dormitoryId: string
    active: TeacherActiveFilter
  }) => void
  resetFilters: () => void
  retry: () => Promise<void>
}

export function useTeachersList(
  pageSize = 25,
  onUnauthenticated?: () => void,
): UseTeachersListResult {
  const [query, setQuery] = useState({
    page: 1,
    search: '',
    dormitoryId: '',
    active: '' as TeacherActiveFilter,
  })
  const requestKey = `${query.page}::${query.search}::${query.dormitoryId}::${query.active}`
  const [prevKey, setPrevKey] = useState(requestKey)
  const [snapshot, setSnapshot] = useState<TeachersListSnapshot>(() =>
    emptySnapshot('loading', 1, pageSize),
  )

  if (prevKey !== requestKey) {
    setPrevKey(requestKey)
    setSnapshot(emptySnapshot('loading', query.page, pageSize))
  }

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const executeFetch = useCallback(async () => {
    controllerRef.current?.abort()
    if (!mountedRef.current) return
    const controller = new AbortController()
    controllerRef.current = controller
    setSnapshot(emptySnapshot('loading', query.page, pageSize))
    const next = await resolveTeachersList(
      { ...query, limit: pageSize },
      controller.signal,
    )
    if (!mountedRef.current || controllerRef.current !== controller) return
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) setSnapshot(next)
  }, [query, pageSize])

  useEffect(() => {
    mountedRef.current = true
    const controller = new AbortController()
    controllerRef.current = controller
    void resolveTeachersList(
      { ...query, limit: pageSize },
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
  }, [query, pageSize])

  const setPage = useCallback((nextPage: number) => {
    setQuery((prev) => ({ ...prev, page: Math.max(1, nextPage) }))
  }, [])

  const applyFilters = useCallback(
    (filters: {
      search: string
      dormitoryId: string
      active: TeacherActiveFilter
    }) => {
      setQuery({
        page: 1,
        search: filters.search.trim(),
        dormitoryId: filters.dormitoryId,
        active: filters.active,
      })
    },
    [],
  )

  const resetFilters = useCallback(() => {
    setQuery({ page: 1, search: '', dormitoryId: '', active: '' })
  }, [])

  return {
    ...snapshot,
    page: query.page,
    search: query.search,
    dormitoryId: query.dormitoryId,
    activeFilter: query.active,
    setPage,
    applyFilters,
    resetFilters,
    retry: executeFetch,
  }
}
