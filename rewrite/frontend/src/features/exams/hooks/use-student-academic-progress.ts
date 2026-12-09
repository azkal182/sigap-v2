import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError } from '@/lib/api-client'
import {
  fetchStudentAcademicProgress,
  type StudentAcademicProgress,
} from '../api/exams'

export type ProgressStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'error'

interface Snapshot {
  status: ProgressStatus
  progress: StudentAcademicProgress | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function emptySnapshot(status: ProgressStatus): Snapshot {
  return {
    status,
    progress: null,
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveProgress(
  studentId: string,
  signal: AbortSignal,
): Promise<Snapshot | 'unauthenticated' | null> {
  try {
    const res = await fetchStudentAcademicProgress(studentId, signal)
    if (signal.aborted) return null
    return {
      status: 'ready',
      progress: res.data,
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
      errorMessage: 'Gagal memuat progres SKS santri.',
    }
  }
}

export function useStudentAcademicProgress(
  studentId: string | undefined,
  enabled: boolean,
  onUnauthenticated?: () => void,
) {
  const key = enabled && studentId ? studentId : ''
  const [prevKey, setPrevKey] = useState(key)
  const [snapshot, setSnapshot] = useState<Snapshot>(() =>
    emptySnapshot(key ? 'loading' : 'idle'),
  )

  if (prevKey !== key) {
    setPrevKey(key)
    setSnapshot(emptySnapshot(key ? 'loading' : 'idle'))
  }

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const reload = useCallback(async () => {
    controllerRef.current?.abort()
    if (!mountedRef.current || !key) return
    const controller = new AbortController()
    controllerRef.current = controller
    setSnapshot(emptySnapshot('loading'))
    const next = await resolveProgress(key, controller.signal)
    if (!mountedRef.current || controllerRef.current !== controller) return
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) setSnapshot(next)
  }, [key])

  useEffect(() => {
    mountedRef.current = true
    if (!key) {
      controllerRef.current?.abort()
      controllerRef.current = null
      return () => {
        mountedRef.current = false
      }
    }
    const controller = new AbortController()
    controllerRef.current = controller
    void resolveProgress(key, controller.signal).then((next) => {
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
  }, [key])

  return { ...snapshot, reload }
}
