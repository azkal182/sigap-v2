import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError } from '@/lib/api-client'
import { fetchShadowSummary, type ShadowSummaryData } from '../api/shadow'

export type ShadowSummaryStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'error'

interface SummarySnapshot {
  status: ShadowSummaryStatus
  data: ShadowSummaryData | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function emptySnapshot(status: ShadowSummaryStatus): SummarySnapshot {
  return {
    status,
    data: null,
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveSummary(
  signal: AbortSignal,
): Promise<SummarySnapshot | 'unauthenticated' | null> {
  try {
    const res = await fetchShadowSummary(signal)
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
      errorMessage: 'Gagal memuat ringkasan monitoring shadow.',
    }
  }
}

export interface UseShadowSummaryResult extends SummarySnapshot {
  reload: () => Promise<void>
}

export function useShadowSummary(
  enabled: boolean,
  onUnauthenticated?: () => void,
): UseShadowSummaryResult {
  const [prevEnabled, setPrevEnabled] = useState(enabled)
  const [snapshot, setSnapshot] = useState<SummarySnapshot>(() =>
    emptySnapshot(enabled ? 'loading' : 'idle'),
  )

  if (prevEnabled !== enabled) {
    setPrevEnabled(enabled)
    setSnapshot(emptySnapshot(enabled ? 'loading' : 'idle'))
  }

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const reload = useCallback(async () => {
    controllerRef.current?.abort()
    if (!mountedRef.current || !enabled) return
    const controller = new AbortController()
    controllerRef.current = controller
    setSnapshot(emptySnapshot('loading'))
    const next = await resolveSummary(controller.signal)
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
    void resolveSummary(controller.signal).then((next) => {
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
  }, [enabled])

  return { ...snapshot, reload }
}
