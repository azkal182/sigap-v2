import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError } from '@/lib/api-client'
import { fetchShadowEventDetail, type ShadowEventItem } from '../api/shadow'

export type ShadowEventDetailStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'not-found'
  | 'error'

interface DetailSnapshot {
  status: ShadowEventDetailStatus
  data: ShadowEventItem | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function emptySnapshot(status: ShadowEventDetailStatus): DetailSnapshot {
  return {
    status,
    data: null,
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveDetail(
  eventId: string,
  signal: AbortSignal,
): Promise<DetailSnapshot | 'unauthenticated' | null> {
  try {
    const res = await fetchShadowEventDetail(eventId, signal)
    if (signal.aborted) return null
    return {
      status: 'ready',
      data: res.data,
      requestId: res.meta.requestId || null,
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
      if (error.status === 404) {
        return {
          ...emptySnapshot('not-found'),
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
      errorMessage: 'Gagal memuat detail event shadow.',
    }
  }
}

export interface UseShadowEventDetailResult extends DetailSnapshot {
  reload: () => Promise<void>
}

export function useShadowEventDetail(
  eventId: string,
  enabled: boolean,
  onUnauthenticated?: () => void,
): UseShadowEventDetailResult {
  const active = enabled && Boolean(eventId)
  const requestKey = active ? eventId : ''
  const [prevKey, setPrevKey] = useState(requestKey)
  const [snapshot, setSnapshot] = useState<DetailSnapshot>(() =>
    emptySnapshot(active ? 'loading' : 'idle'),
  )

  if (prevKey !== requestKey) {
    setPrevKey(requestKey)
    setSnapshot(emptySnapshot(active ? 'loading' : 'idle'))
  }

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const reload = useCallback(async () => {
    controllerRef.current?.abort()
    if (!mountedRef.current || !active) return
    const controller = new AbortController()
    controllerRef.current = controller
    setSnapshot(emptySnapshot('loading'))
    const next = await resolveDetail(eventId, controller.signal)
    if (!mountedRef.current || controllerRef.current !== controller) return
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) setSnapshot(next)
  }, [active, eventId])

  useEffect(() => {
    mountedRef.current = true
    if (!active) {
      controllerRef.current?.abort()
      controllerRef.current = null
      return () => {
        mountedRef.current = false
      }
    }
    const controller = new AbortController()
    controllerRef.current = controller
    void resolveDetail(eventId, controller.signal).then((next) => {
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
  }, [active, eventId])

  return { ...snapshot, reload }
}
