import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError } from '@/lib/api-client'
import { fetchAuditEventDetail, type AuditEvent } from '../api/audit'

export type AuditDetailStatus =
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'not-found'
  | 'unauthenticated'
  | 'error'

export interface UseAuditEventDetailResult {
  status: AuditDetailStatus
  event: AuditEvent | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  retry: () => Promise<void>
}

interface AuditDetailSnapshot {
  status: AuditDetailStatus
  event: AuditEvent | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function createLoadingSnapshot(): AuditDetailSnapshot {
  return {
    status: 'loading',
    event: null,
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveAuditDetailSnapshot(
  eventId: string,
  signal: AbortSignal,
): Promise<AuditDetailSnapshot | null> {
  if (!eventId.trim()) {
    return {
      status: 'not-found',
      event: null,
      requestId: null,
      errorCode: 'NOT_FOUND',
      errorMessage: 'Identitas event audit tidak valid.',
    }
  }
  try {
    const response = await fetchAuditEventDetail(eventId, signal)
    if (signal.aborted) {
      return null
    }
    return {
      status: 'ready',
      event: response.data,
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
          event: null,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      if (error.status === 403) {
        return {
          status: 'forbidden',
          event: null,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      if (error.status === 404 || error.status === 400) {
        return {
          status: 'not-found',
          event: null,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        status: 'error',
        event: null,
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      event: null,
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat detail event audit.',
    }
  }
}

export function useAuditEventDetail(
  eventId: string,
  onUnauthenticated?: () => void,
): UseAuditEventDetailResult {
  const [prevEventId, setPrevEventId] = useState(eventId)
  const [snapshot, setSnapshot] = useState<AuditDetailSnapshot>(
    createLoadingSnapshot,
  )

  if (prevEventId !== eventId) {
    setPrevEventId(eventId)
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
    const next = await resolveAuditDetailSnapshot(id, controller.signal)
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
    void resolveAuditDetailSnapshot(eventId, controller.signal).then((next) => {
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
  }, [eventId])

  const retry = useCallback(async () => {
    await executeFetch(eventId)
  }, [executeFetch, eventId])

  return {
    status: snapshot.status,
    event: snapshot.event,
    requestId: snapshot.requestId,
    errorCode: snapshot.errorCode,
    errorMessage: snapshot.errorMessage,
    retry,
  }
}
