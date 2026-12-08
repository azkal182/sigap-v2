import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError } from '@/lib/api-client'
import {
  fetchAttendancePreview,
  type AttendancePreviewData,
} from '../api/attendance'

export type AttendancePreviewStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'not-found'
  | 'conflict'
  | 'error'

interface PreviewSnapshot {
  status: AttendancePreviewStatus
  data: AttendancePreviewData | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function emptySnapshot(status: AttendancePreviewStatus): PreviewSnapshot {
  return {
    status,
    data: null,
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolvePreview(
  scheduleId: string,
  date: string,
  signal: AbortSignal,
): Promise<PreviewSnapshot | 'unauthenticated' | null> {
  try {
    const res = await fetchAttendancePreview({ scheduleId, date }, signal)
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
      if (error.status === 409) {
        return {
          ...emptySnapshot('conflict'),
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
      errorMessage: 'Gagal memuat pratinjau absensi.',
    }
  }
}

export interface UseAttendancePreviewResult extends PreviewSnapshot {
  isReloading: boolean
  reload: () => Promise<void>
}

export function useAttendancePreview(
  scheduleId: string,
  date: string,
  enabled: boolean,
  onUnauthenticated?: () => void,
): UseAttendancePreviewResult {
  const active = enabled && Boolean(scheduleId) && Boolean(date)
  const requestKey = active ? `${scheduleId}::${date}` : ''
  const [prevKey, setPrevKey] = useState(requestKey)
  const [snapshot, setSnapshot] = useState<PreviewSnapshot>(() =>
    emptySnapshot(active ? 'loading' : 'idle'),
  )
  const [isReloading, setIsReloading] = useState(false)

  if (prevKey !== requestKey) {
    setPrevKey(requestKey)
    setSnapshot(emptySnapshot(active ? 'loading' : 'idle'))
    setIsReloading(false)
  }

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)
  const hasDataRef = useRef(snapshot.data !== null)

  useEffect(() => {
    hasDataRef.current = snapshot.data !== null
  }, [snapshot.data])

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const reload = useCallback(async () => {
    controllerRef.current?.abort()
    if (!mountedRef.current || !active) return
    const controller = new AbortController()
    controllerRef.current = controller
    if (hasDataRef.current) {
      setIsReloading(true)
    } else {
      setSnapshot(emptySnapshot('loading'))
    }
    const next = await resolvePreview(scheduleId, date, controller.signal)
    if (!mountedRef.current || controllerRef.current !== controller) return
    setIsReloading(false)
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) setSnapshot(next)
  }, [active, scheduleId, date])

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
    void resolvePreview(scheduleId, date, controller.signal).then((next) => {
      if (!mountedRef.current || controllerRef.current !== controller) return
      setIsReloading(false)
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
  }, [active, scheduleId, date])

  return {
    ...snapshot,
    isReloading,
    reload,
  }
}
