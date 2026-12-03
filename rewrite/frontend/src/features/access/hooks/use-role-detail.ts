import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError } from '@/lib/api-client'
import { fetchRoleDetail, type RoleDetail } from '../api/access'

export type RoleDetailStatus =
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'not-found'
  | 'unauthenticated'
  | 'error'

export interface UseRoleDetailResult {
  status: RoleDetailStatus
  roleDetail: RoleDetail | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  reload: () => Promise<void>
}

interface RoleDetailSnapshot {
  status: RoleDetailStatus
  roleDetail: RoleDetail | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function createLoadingSnapshot(): RoleDetailSnapshot {
  return {
    status: 'loading',
    roleDetail: null,
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveRoleDetailSnapshot(
  roleId: string,
  signal: AbortSignal,
): Promise<RoleDetailSnapshot | null> {
  if (!roleId.trim()) {
    return {
      status: 'not-found',
      roleDetail: null,
      requestId: null,
      errorCode: 'NOT_FOUND',
      errorMessage: 'Identitas role tidak valid.',
    }
  }
  try {
    const response = await fetchRoleDetail(roleId, signal)
    if (signal.aborted) {
      return null
    }
    return {
      status: 'ready',
      roleDetail: response.data,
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
          roleDetail: null,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      if (error.status === 403) {
        return {
          status: 'forbidden',
          roleDetail: null,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      if (error.status === 404 || error.status === 400) {
        return {
          status: 'not-found',
          roleDetail: null,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        status: 'error',
        roleDetail: null,
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      roleDetail: null,
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat detail role.',
    }
  }
}

export function useRoleDetail(
  roleId: string,
  onUnauthenticated?: () => void,
): UseRoleDetailResult {
  const [prevRoleId, setPrevRoleId] = useState(roleId)
  const [snapshot, setSnapshot] = useState<RoleDetailSnapshot>(
    createLoadingSnapshot,
  )

  if (prevRoleId !== roleId) {
    setPrevRoleId(roleId)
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
    const next = await resolveRoleDetailSnapshot(id, controller.signal)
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
    void resolveRoleDetailSnapshot(roleId, controller.signal).then((next) => {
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
  }, [roleId])

  const reload = useCallback(async () => {
    await executeFetch(roleId)
  }, [executeFetch, roleId])

  return {
    status: snapshot.status,
    roleDetail: snapshot.roleDetail,
    requestId: snapshot.requestId,
    errorCode: snapshot.errorCode,
    errorMessage: snapshot.errorMessage,
    reload,
  }
}
