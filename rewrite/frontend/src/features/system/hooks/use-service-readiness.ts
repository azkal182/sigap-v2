import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError } from '@/lib/api-client'
import { fetchReadiness } from '../api/health'

export type ServiceConnectionStatus = 'loading' | 'ready' | 'unavailable'

export interface ServiceReadinessState {
  status: ServiceConnectionStatus
  requestId: string | null
  errorCode: string | null
  message: string
  retry: () => Promise<void>
}

interface ReadinessSnapshot {
  status: ServiceConnectionStatus
  requestId: string | null
  errorCode: string | null
}

async function resolveReadinessSnapshot(
  signal: AbortSignal,
): Promise<ReadinessSnapshot | null> {
  try {
    const response = await fetchReadiness(signal)
    if (signal.aborted) {
      return null
    }
    return {
      status: 'ready',
      requestId: response.meta.requestId || null,
      errorCode: null,
    }
  } catch (error) {
    if (signal.aborted) {
      return null
    }
    if (error instanceof DOMException && error.name === 'AbortError') {
      return null
    }
    if (error instanceof ApiClientError) {
      return {
        status: 'unavailable',
        requestId: error.requestId,
        errorCode: error.code,
      }
    }
    return {
      status: 'unavailable',
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
    }
  }
}

export function useServiceReadiness(): ServiceReadinessState {
  const [snapshot, setSnapshot] = useState<ReadinessSnapshot>({
    status: 'loading',
    requestId: null,
    errorCode: null,
  })
  const activeControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  const retry = useCallback(async () => {
    activeControllerRef.current?.abort()
    if (!mountedRef.current) {
      return
    }
    const controller = new AbortController()
    activeControllerRef.current = controller
    setSnapshot((prev) => ({
      ...prev,
      status: 'loading',
    }))
    const next = await resolveReadinessSnapshot(controller.signal)
    if (next && mountedRef.current && activeControllerRef.current === controller) {
      setSnapshot(next)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    const controller = new AbortController()
    activeControllerRef.current = controller
    void resolveReadinessSnapshot(controller.signal).then((next) => {
      if (next && mountedRef.current && activeControllerRef.current === controller) {
        setSnapshot(next)
      }
    })
    return () => {
      mountedRef.current = false
      activeControllerRef.current?.abort()
      activeControllerRef.current = null
    }
  }, [])

  const message =
    snapshot.status === 'loading'
      ? 'Memeriksa koneksi…'
      : snapshot.status === 'ready'
        ? 'Layanan tersedia'
        : 'Layanan belum tersedia'

  return {
    status: snapshot.status,
    requestId: snapshot.requestId,
    errorCode: snapshot.errorCode,
    message,
    retry,
  }
}
