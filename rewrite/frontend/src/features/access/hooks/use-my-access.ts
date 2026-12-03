import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { useAuthSession } from '@/features/auth'
import { ApiClientError } from '@/lib/api-client'
import {
  fetchMyAccess,
  type AccessDormitory,
  type AccessPermission,
  type GroupScope,
} from '../api/access'
import { formatPermissionKey } from '../schemas/access-schemas'

export type MyAccessStatus = 'idle' | 'loading' | 'ready' | 'error'

export interface UseMyAccessResult {
  status: MyAccessStatus
  allDormitories: boolean
  permissions: AccessPermission[]
  permissionKeys: ReadonlySet<string>
  groupScopes: GroupScope[]
  dormitories: AccessDormitory[]
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  hasPermission: (resource: string, action: string) => boolean
  hasAnyPermission: (keys: readonly string[]) => boolean
  refreshAccess: () => Promise<void>
}

interface MyAccessSnapshot {
  status: MyAccessStatus
  allDormitories: boolean
  permissions: AccessPermission[]
  groupScopes: GroupScope[]
  dormitories: AccessDormitory[]
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function createEmptySnapshot(status: MyAccessStatus): MyAccessSnapshot {
  return {
    status,
    allDormitories: false,
    permissions: [],
    groupScopes: [],
    dormitories: [],
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveMyAccessSnapshot(
  signal: AbortSignal,
): Promise<MyAccessSnapshot | 'unauthenticated' | null> {
  try {
    const response = await fetchMyAccess(signal)
    if (signal.aborted) {
      return null
    }
    return {
      status: 'ready',
      allDormitories: response.data.allDormitories ?? false,
      permissions: response.data.permissions,
      groupScopes: response.data.groupScopes,
      dormitories: response.data.dormitories,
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
        return 'unauthenticated'
      }
      return {
        status: 'error',
        allDormitories: false,
        permissions: [],
        groupScopes: [],
        dormitories: [],
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      allDormitories: false,
      permissions: [],
      groupScopes: [],
      dormitories: [],
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat hak akses sesi.',
    }
  }
}

export const MyAccessContext = createContext<UseMyAccessResult | null>(null)

export function useMyAccessController(): UseMyAccessResult {
  const { status: authStatus, user, refreshSession } = useAuthSession()
  const activeUserId = authStatus === 'authenticated' ? (user?.id ?? null) : null

  const [prevUserId, setPrevUserId] = useState<string | null>(activeUserId)
  const [snapshot, setSnapshot] = useState<MyAccessSnapshot>(() =>
    createEmptySnapshot(activeUserId ? 'loading' : 'idle'),
  )

  if (prevUserId !== activeUserId) {
    setPrevUserId(activeUserId)
    setSnapshot(createEmptySnapshot(activeUserId ? 'loading' : 'idle'))
  }

  const activeControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const refreshSessionRef = useRef(refreshSession)

  useEffect(() => {
    refreshSessionRef.current = refreshSession
  }, [refreshSession])

  const executeFetch = useCallback(async () => {
    activeControllerRef.current?.abort()
    if (!mountedRef.current || !activeUserId) {
      return
    }
    const controller = new AbortController()
    activeControllerRef.current = controller
    setSnapshot(createEmptySnapshot('loading'))
    const next = await resolveMyAccessSnapshot(controller.signal)
    if (!mountedRef.current || activeControllerRef.current !== controller) {
      return
    }
    if (next === 'unauthenticated') {
      setSnapshot(createEmptySnapshot('idle'))
      void refreshSessionRef.current()
      return
    }
    if (next) {
      setSnapshot(next)
    }
  }, [activeUserId])

  useEffect(() => {
    mountedRef.current = true
    if (!activeUserId) {
      activeControllerRef.current?.abort()
      activeControllerRef.current = null
      return () => {
        mountedRef.current = false
      }
    }
    const controller = new AbortController()
    activeControllerRef.current = controller
    void resolveMyAccessSnapshot(controller.signal).then((next) => {
      if (!mountedRef.current || activeControllerRef.current !== controller) {
        return
      }
      if (next === 'unauthenticated') {
        setSnapshot(createEmptySnapshot('idle'))
        void refreshSessionRef.current()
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
  }, [activeUserId])

  const permissionKeys = useMemo(() => {
    const keys = new Set<string>()
    for (const perm of snapshot.permissions) {
      keys.add(formatPermissionKey(perm.resource, perm.action))
    }
    return keys
  }, [snapshot.permissions])

  const hasPermission = useCallback(
    (resource: string, action: string) =>
      permissionKeys.has(formatPermissionKey(resource, action)),
    [permissionKeys],
  )

  const hasAnyPermission = useCallback(
    (keys: readonly string[]) => keys.some((key) => permissionKeys.has(key)),
    [permissionKeys],
  )

  return useMemo<UseMyAccessResult>(
    () => ({
      status: snapshot.status,
      allDormitories: snapshot.allDormitories,
      permissions: snapshot.permissions,
      permissionKeys,
      groupScopes: snapshot.groupScopes,
      dormitories: snapshot.dormitories,
      requestId: snapshot.requestId,
      errorCode: snapshot.errorCode,
      errorMessage: snapshot.errorMessage,
      hasPermission,
      hasAnyPermission,
      refreshAccess: executeFetch,
    }),
    [
      snapshot,
      permissionKeys,
      hasPermission,
      hasAnyPermission,
      executeFetch,
    ],
  )
}

export function useMyAccess(): UseMyAccessResult {
  const context = useContext(MyAccessContext)
  if (!context) {
    throw new Error('useMyAccess must be used within MyAccessProvider')
  }
  return context
}
