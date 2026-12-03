import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError } from '@/lib/api-client'
import { fetchUserDetail, type AdminUserDetail } from '../api/access'

export type UserDetailStatus =
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'not-found'
  | 'unauthenticated'
  | 'error'

export interface UseUserDetailResult {
  status: UserDetailStatus
  userDetail: AdminUserDetail | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  reload: () => Promise<void>
}

interface UserDetailSnapshot {
  status: UserDetailStatus
  userDetail: AdminUserDetail | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function createLoadingSnapshot(): UserDetailSnapshot {
  return {
    status: 'loading',
    userDetail: null,
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveUserDetailSnapshot(
  userId: string,
  signal: AbortSignal,
): Promise<UserDetailSnapshot | null> {
  if (!userId.trim()) {
    return {
      status: 'not-found',
      userDetail: null,
      requestId: null,
      errorCode: 'NOT_FOUND',
      errorMessage: 'Identitas akun tidak valid.',
    }
  }
  try {
    const response = await fetchUserDetail(userId, signal)
    if (signal.aborted) {
      return null
    }
    return {
      status: 'ready',
      userDetail: response.data,
      requestId: response.meta.requestId || null,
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
          userDetail: null,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      if (error.status === 403) {
        return {
          status: 'forbidden',
          userDetail: null,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      if (error.status === 404 || error.status === 400) {
        return {
          status: 'not-found',
          userDetail: null,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        status: 'error',
        userDetail: null,
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      userDetail: null,
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat detail akun.',
    }
  }
}

export function useUserDetail(
  userId: string,
  onUnauthenticated?: () => void,
): UseUserDetailResult {
  const [prevUserId, setPrevUserId] = useState(userId)
  const [snapshot, setSnapshot] = useState<UserDetailSnapshot>(
    createLoadingSnapshot,
  )

  if (prevUserId !== userId) {
    setPrevUserId(userId)
    setSnapshot(createLoadingSnapshot())
  }

  const activeControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const executeFetch = useCallback(async (id: string) => {
    activeControllerRef.current?.abort()
    if (!mountedRef.current) {
      return
    }
    const controller = new AbortController()
    activeControllerRef.current = controller
    setSnapshot(createLoadingSnapshot())
    const next = await resolveUserDetailSnapshot(id, controller.signal)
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
  }, [])

  useEffect(() => {
    mountedRef.current = true
    const controller = new AbortController()
    activeControllerRef.current = controller
    void resolveUserDetailSnapshot(userId, controller.signal).then((next) => {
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
  }, [userId])

  const reload = useCallback(async () => {
    await executeFetch(userId)
  }, [executeFetch, userId])

  return {
    status: snapshot.status,
    userDetail: snapshot.userDetail,
    requestId: snapshot.requestId,
    errorCode: snapshot.errorCode,
    errorMessage: snapshot.errorMessage,
    reload,
  }
}
