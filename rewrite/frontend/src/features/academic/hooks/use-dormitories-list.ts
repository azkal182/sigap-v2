import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  fetchDormitoriesList,
  type AcademicGroupScope,
  type DormitoryListItem,
} from '../api/academic'

export type DormitoriesListStatus = 'loading' | 'ready' | 'forbidden' | 'error'
export type DormitoryGroupFilter = 'ALL' | AcademicGroupScope

interface DormitoriesListSnapshot {
  status: DormitoriesListStatus
  dormitories: DormitoryListItem[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function emptyPagination(page: number, limit: number): ApiPaginationMeta {
  return { page, limit, total: 0, totalPages: 0 }
}

function emptySnapshot(
  status: DormitoriesListStatus,
  page: number,
  limit: number,
): DormitoriesListSnapshot {
  return {
    status,
    dormitories: [],
    pagination: emptyPagination(page, limit),
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveDormitoriesList(
  page: number,
  limit: number,
  search: string,
  groupScope: DormitoryGroupFilter,
  signal: AbortSignal,
): Promise<DormitoriesListSnapshot | 'unauthenticated' | null> {
  try {
    const result = await fetchDormitoriesList(
      {
        page,
        limit,
        ...(search.trim() ? { search: search.trim() } : {}),
        ...(groupScope !== 'ALL' ? { groupScope } : {}),
      },
      signal,
    )
    if (signal.aborted) {
      return null
    }
    return {
      status: 'ready',
      dormitories: result.items,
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
          dormitories: [],
          pagination: emptyPagination(page, limit),
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        status: 'error',
        dormitories: [],
        pagination: emptyPagination(page, limit),
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      dormitories: [],
      pagination: emptyPagination(page, limit),
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat daftar asrama.',
    }
  }
}

export interface UseDormitoriesListResult extends DormitoriesListSnapshot {
  page: number
  search: string
  groupScope: DormitoryGroupFilter
  setPage: (page: number) => void
  applySearch: (search: string) => void
  setGroupScope: (groupScope: DormitoryGroupFilter) => void
  resetFilters: () => void
  retry: () => Promise<void>
}

export function useDormitoriesList(
  pageSize = 25,
  onUnauthenticated?: () => void,
): UseDormitoriesListResult {
  const [query, setQuery] = useState<{
    page: number
    search: string
    groupScope: DormitoryGroupFilter
  }>({
    page: 1,
    search: '',
    groupScope: 'ALL',
  })
  const requestKey = `${query.page}::${query.search}::${query.groupScope}`
  const [prevKey, setPrevKey] = useState(requestKey)
  const [snapshot, setSnapshot] = useState<DormitoriesListSnapshot>(() =>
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
    if (!mountedRef.current) {
      return
    }
    const controller = new AbortController()
    controllerRef.current = controller
    setSnapshot(emptySnapshot('loading', query.page, pageSize))
    const next = await resolveDormitoriesList(
      query.page,
      pageSize,
      query.search,
      query.groupScope,
      controller.signal,
    )
    if (!mountedRef.current || controllerRef.current !== controller) {
      return
    }
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) {
      setSnapshot(next)
    }
  }, [query.page, query.search, query.groupScope, pageSize])

  useEffect(() => {
    mountedRef.current = true
    const controller = new AbortController()
    controllerRef.current = controller
    void resolveDormitoriesList(
      query.page,
      pageSize,
      query.search,
      query.groupScope,
      controller.signal,
    ).then((next) => {
      if (!mountedRef.current || controllerRef.current !== controller) {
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
      controllerRef.current?.abort()
      controllerRef.current = null
    }
  }, [query.page, query.search, query.groupScope, pageSize])

  const setPage = useCallback((nextPage: number) => {
    setQuery((prev) => ({ ...prev, page: Math.max(1, nextPage) }))
  }, [])

  const applySearch = useCallback((nextSearch: string) => {
    setQuery((prev) => ({ ...prev, page: 1, search: nextSearch.trim() }))
  }, [])

  const setGroupScope = useCallback((nextGroup: DormitoryGroupFilter) => {
    setQuery((prev) => ({ ...prev, page: 1, groupScope: nextGroup }))
  }, [])

  const resetFilters = useCallback(() => {
    setQuery({ page: 1, search: '', groupScope: 'ALL' })
  }, [])

  return {
    ...snapshot,
    page: query.page,
    search: query.search,
    groupScope: query.groupScope,
    setPage,
    applySearch,
    setGroupScope,
    resetFilters,
    retry: executeFetch,
  }
}
