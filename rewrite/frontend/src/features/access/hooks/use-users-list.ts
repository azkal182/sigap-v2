import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  fetchUsersList,
  type AdminUserSummary,
  type UserListQuery,
} from '../api/access'

export type UsersQueryStatus =
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'unauthenticated'
  | 'error'

export interface UseUsersListResult {
  status: UsersQueryStatus
  users: AdminUserSummary[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  page: number
  limit: number
  search: string
  setPage: (page: number) => void
  applySearch: (search: string) => void
  resetSearch: () => void
  retry: () => Promise<void>
}

const DEFAULT_PAGINATION: ApiPaginationMeta = {
  page: 1,
  limit: 25,
  total: 0,
  totalPages: 0,
}

interface UsersListSnapshot {
  status: UsersQueryStatus
  users: AdminUserSummary[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function createLoadingSnapshot(limit: number): UsersListSnapshot {
  return {
    status: 'loading',
    users: [],
    pagination: { ...DEFAULT_PAGINATION, limit },
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveUsersListSnapshot(
  query: UserListQuery,
  signal: AbortSignal,
): Promise<UsersListSnapshot | null> {
  try {
    const result = await fetchUsersList(query, signal)
    if (signal.aborted) {
      return null
    }
    return {
      status: 'ready',
      users: result.items,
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
          users: [],
          pagination: DEFAULT_PAGINATION,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      if (error.status === 403) {
        return {
          status: 'forbidden',
          users: [],
          pagination: DEFAULT_PAGINATION,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        status: 'error',
        users: [],
        pagination: DEFAULT_PAGINATION,
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      users: [],
      pagination: DEFAULT_PAGINATION,
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat daftar akun.',
    }
  }
}

export function useUsersList(
  initialLimit = 25,
  onUnauthenticated?: () => void,
): UseUsersListResult {
  const [page, setPageState] = useState(1)
  const [limit] = useState(initialLimit)
  const [search, setSearch] = useState('')

  const query = useMemo<UserListQuery>(
    () => ({
      page,
      limit,
      ...(search.trim() ? { search: search.trim() } : {}),
    }),
    [page, limit, search],
  )

  const queryKey = JSON.stringify([query.page, query.limit, query.search ?? ''])
  const [prevQueryKey, setPrevQueryKey] = useState(queryKey)
  const [snapshot, setSnapshot] = useState<UsersListSnapshot>(() =>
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
    async (currentQuery: UserListQuery) => {
      activeControllerRef.current?.abort()
      if (!mountedRef.current) {
        return
      }
      const controller = new AbortController()
      activeControllerRef.current = controller
      setSnapshot(createLoadingSnapshot(currentQuery.limit ?? limit))
      const next = await resolveUsersListSnapshot(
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
    void resolveUsersListSnapshot(query, controller.signal).then((next) => {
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

  const applySearch = useCallback((nextSearch: string) => {
    setPageState(1)
    setSearch(nextSearch.trim())
  }, [])

  const resetSearch = useCallback(() => {
    setPageState(1)
    setSearch('')
  }, [])

  const retry = useCallback(async () => {
    await executeFetch(query)
  }, [executeFetch, query])

  return {
    status: snapshot.status,
    users: snapshot.users,
    pagination: snapshot.pagination,
    requestId: snapshot.requestId,
    errorCode: snapshot.errorCode,
    errorMessage: snapshot.errorMessage,
    page,
    limit,
    search,
    setPage,
    applySearch,
    resetSearch,
    retry,
  }
}
