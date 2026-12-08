import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  fetchSecurityGatePasses,
  type SecurityGateListQuery,
  type SecurityGatePass,
} from '../api/security'

export type GatePassListStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'error'

interface Snapshot {
  status: GatePassListStatus
  items: SecurityGatePass[]
  pagination: ApiPaginationMeta | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function emptySnapshot(status: GatePassListStatus): Snapshot {
  return {
    status,
    items: [],
    pagination: null,
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolvePasses(
  query: SecurityGateListQuery,
  signal: AbortSignal,
): Promise<Snapshot | 'unauthenticated' | null> {
  try {
    const res = await fetchSecurityGatePasses(query, signal)
    if (signal.aborted) return null
    return {
      status: 'ready',
      items: res.items,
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
          ...emptySnapshot('forbidden'),
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        ...emptySnapshot('error'),
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      ...emptySnapshot('error'),
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat daftar keluar-kembali keamanan.',
    }
  }
}

export interface UseGatePassesResult extends Snapshot {
  reload: () => Promise<void>
}

export function useGatePasses(
  query: SecurityGateListQuery,
  enabled: boolean,
  onUnauthenticated?: () => void,
): UseGatePassesResult {
  const queryKey = enabled
    ? JSON.stringify([
        query.page ?? 1,
        query.limit ?? 25,
        query.state ?? '',
        query.source ?? '',
        query.dormitoryId ?? '',
        query.studentId ?? '',
        query.search ?? '',
      ])
    : ''

  const [prevKey, setPrevKey] = useState(queryKey)
  const [snapshot, setSnapshot] = useState<Snapshot>(() =>
    emptySnapshot(enabled ? 'loading' : 'idle'),
  )

  if (prevKey !== queryKey) {
    setPrevKey(queryKey)
    setSnapshot(emptySnapshot(enabled ? 'loading' : 'idle'))
  }

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const queryRef = useRef(query)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    queryRef.current = query
  }, [query])

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const reload = useCallback(async () => {
    controllerRef.current?.abort()
    if (!mountedRef.current || !enabled) return
    const controller = new AbortController()
    controllerRef.current = controller
    setSnapshot(emptySnapshot('loading'))
    const next = await resolvePasses(queryRef.current, controller.signal)
    if (!mountedRef.current || controllerRef.current !== controller) return
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) setSnapshot(next)
  }, [enabled])

  useEffect(() => {
    mountedRef.current = true
    if (!enabled) {
      controllerRef.current?.abort()
      controllerRef.current = null
      return () => {
        mountedRef.current = false
      }
    }
    const controller = new AbortController()
    controllerRef.current = controller
    void resolvePasses(queryRef.current, controller.signal).then((next) => {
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
  }, [enabled, queryKey])

  return { ...snapshot, reload }
}
