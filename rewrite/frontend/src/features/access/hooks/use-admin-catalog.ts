import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError } from '@/lib/api-client'
import {
  fetchDormitoriesCatalog,
  fetchPermissionsCatalog,
  fetchRolesCatalog,
  type AccessDormitory,
  type AccessPermission,
  type AdminRoleSummary,
} from '../api/access'

export type CatalogStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'unauthenticated'
  | 'error'

export interface UseAdminCatalogResult {
  status: CatalogStatus
  roles: AdminRoleSummary[]
  permissions: AccessPermission[]
  dormitories: AccessDormitory[]
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  retry: () => Promise<void>
}

interface CatalogSnapshot {
  status: CatalogStatus
  roles: AdminRoleSummary[]
  permissions: AccessPermission[]
  dormitories: AccessDormitory[]
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function createEmptySnapshot(status: 'idle' | 'loading'): CatalogSnapshot {
  return {
    status,
    roles: [],
    permissions: [],
    dormitories: [],
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

export interface AdminCatalogOptions {
  enabled?: boolean
  includeRoles?: boolean
  includePermissions?: boolean
  includeDormitories?: boolean
}

async function resolveCatalogSnapshot(
  options: {
    includeRoles: boolean
    includePermissions: boolean
    includeDormitories: boolean
  },
  signal: AbortSignal,
): Promise<CatalogSnapshot | null> {
  try {
    const [rolesRes, permissionsRes, dormitoriesRes] = await Promise.all([
      options.includeRoles ? fetchRolesCatalog(signal) : Promise.resolve(null),
      options.includePermissions
        ? fetchPermissionsCatalog(signal)
        : Promise.resolve(null),
      options.includeDormitories
        ? fetchDormitoriesCatalog(signal)
        : Promise.resolve(null),
    ])
    if (signal.aborted) {
      return null
    }
    return {
      status: 'ready',
      roles: rolesRes?.data ?? [],
      permissions: permissionsRes?.data ?? [],
      dormitories: dormitoriesRes?.data ?? [],
      requestId:
        rolesRes?.meta.requestId ??
        permissionsRes?.meta.requestId ??
        dormitoriesRes?.meta.requestId ??
        null,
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
          roles: [],
          permissions: [],
          dormitories: [],
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      if (error.status === 403) {
        return {
          status: 'forbidden',
          roles: [],
          permissions: [],
          dormitories: [],
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        status: 'error',
        roles: [],
        permissions: [],
        dormitories: [],
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      roles: [],
      permissions: [],
      dormitories: [],
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat katalog administrasi akses.',
    }
  }
}

export function useAdminCatalog(
  options: AdminCatalogOptions = {},
  onUnauthenticated?: () => void,
): UseAdminCatalogResult {
  const enabled = options.enabled ?? true
  const includeRoles = options.includeRoles ?? true
  const includePermissions = options.includePermissions ?? true
  const includeDormitories = options.includeDormitories ?? true
  const optionsKey = `${enabled}|${includeRoles}|${includePermissions}|${includeDormitories}`

  const [prevKey, setPrevKey] = useState(optionsKey)
  const [snapshot, setSnapshot] = useState<CatalogSnapshot>(() =>
    createEmptySnapshot(enabled ? 'loading' : 'idle'),
  )

  if (prevKey !== optionsKey) {
    setPrevKey(optionsKey)
    setSnapshot(createEmptySnapshot(enabled ? 'loading' : 'idle'))
  }

  const activeControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const executeFetch = useCallback(async () => {
    activeControllerRef.current?.abort()
    if (!mountedRef.current || !enabled) {
      return
    }
    const controller = new AbortController()
    activeControllerRef.current = controller
    setSnapshot(createEmptySnapshot('loading'))
    const next = await resolveCatalogSnapshot(
      { includeRoles, includePermissions, includeDormitories },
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
  }, [enabled, includeRoles, includePermissions, includeDormitories])

  useEffect(() => {
    mountedRef.current = true
    if (!enabled) {
      activeControllerRef.current?.abort()
      activeControllerRef.current = null
      return () => {
        mountedRef.current = false
      }
    }
    const controller = new AbortController()
    activeControllerRef.current = controller
    void resolveCatalogSnapshot(
      { includeRoles, includePermissions, includeDormitories },
      controller.signal,
    ).then((next) => {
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
  }, [enabled, includeRoles, includePermissions, includeDormitories])

  return {
    status: snapshot.status,
    roles: snapshot.roles,
    permissions: snapshot.permissions,
    dormitories: snapshot.dormitories,
    requestId: snapshot.requestId,
    errorCode: snapshot.errorCode,
    errorMessage: snapshot.errorMessage,
    retry: executeFetch,
  }
}
