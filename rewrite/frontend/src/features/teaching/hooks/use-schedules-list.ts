import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import { fetchSchedulesList, type ScheduleItem } from '../api/teaching'

export type SchedulesListStatus = 'loading' | 'ready' | 'forbidden' | 'error'
export type ScheduleActiveFilter = '' | 'true' | 'false'

interface SchedulesSnapshot {
  status: SchedulesListStatus
  schedules: ScheduleItem[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function emptyPagination(page: number, limit: number): ApiPaginationMeta {
  return { page, limit, total: 0, totalPages: 0 }
}

function emptySnapshot(
  status: SchedulesListStatus,
  page: number,
  limit: number,
): SchedulesSnapshot {
  return {
    status,
    schedules: [],
    pagination: emptyPagination(page, limit),
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

export interface ScheduleFiltersState {
  search: string
  dormitoryId: string
  teacherId: string
  classId: string
  active: ScheduleActiveFilter
}

async function resolveSchedules(
  params: ScheduleFiltersState & { page: number; limit: number },
  signal: AbortSignal,
): Promise<SchedulesSnapshot | 'unauthenticated' | null> {
  try {
    const res = await fetchSchedulesList(
      {
        page: params.page,
        limit: params.limit,
        ...(params.search.trim() ? { search: params.search.trim() } : {}),
        ...(params.dormitoryId ? { dormitoryId: params.dormitoryId } : {}),
        ...(params.teacherId ? { teacherId: params.teacherId } : {}),
        ...(params.classId ? { classId: params.classId } : {}),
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
      schedules: res.items,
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
          ...emptySnapshot('forbidden', params.page, params.limit),
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        ...emptySnapshot('error', params.page, params.limit),
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      ...emptySnapshot('error', params.page, params.limit),
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat daftar jadwal pelajaran.',
    }
  }
}

export interface UseSchedulesListResult extends SchedulesSnapshot {
  page: number
  filters: ScheduleFiltersState
  setPage: (page: number) => void
  applyFilters: (filters: ScheduleFiltersState) => void
  resetFilters: () => void
  retry: () => Promise<void>
}

const DEFAULT_FILTERS: ScheduleFiltersState = {
  search: '',
  dormitoryId: '',
  teacherId: '',
  classId: '',
  active: '',
}

export function useSchedulesList(
  pageSize = 25,
  onUnauthenticated?: () => void,
): UseSchedulesListResult {
  const [query, setQuery] = useState<ScheduleFiltersState & { page: number }>({
    ...DEFAULT_FILTERS,
    page: 1,
  })
  const requestKey = `${query.page}::${query.search}::${query.dormitoryId}::${query.teacherId}::${query.classId}::${query.active}`
  const [prevKey, setPrevKey] = useState(requestKey)
  const [snapshot, setSnapshot] = useState<SchedulesSnapshot>(() =>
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
    const next = await resolveSchedules(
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
    void resolveSchedules({ ...query, limit: pageSize }, controller.signal).then(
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
  }, [query, pageSize])

  const setPage = useCallback((nextPage: number) => {
    setQuery((prev) => ({ ...prev, page: Math.max(1, nextPage) }))
  }, [])

  const applyFilters = useCallback((filters: ScheduleFiltersState) => {
    setQuery({
      page: 1,
      search: filters.search.trim(),
      dormitoryId: filters.dormitoryId,
      teacherId: filters.teacherId,
      classId: filters.classId,
      active: filters.active,
    })
  }, [])

  const resetFilters = useCallback(() => {
    setQuery({ ...DEFAULT_FILTERS, page: 1 })
  }, [])

  return {
    ...snapshot,
    page: query.page,
    filters: {
      search: query.search,
      dormitoryId: query.dormitoryId,
      teacherId: query.teacherId,
      classId: query.classId,
      active: query.active,
    },
    setPage,
    applyFilters,
    resetFilters,
    retry: executeFetch,
  }
}
