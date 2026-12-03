import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError } from '@/lib/api-client'
import {
  fetchStudentPlacementOptions,
  type StudentPlacementClass,
  type StudentPlacementDormitory,
} from '../api/students'

export type PlacementOptionsStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'error'

interface PlacementOptionsSnapshot {
  status: PlacementOptionsStatus
  dormitories: StudentPlacementDormitory[]
  classes: StudentPlacementClass[]
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function createEmptySnapshot(
  status: PlacementOptionsStatus,
): PlacementOptionsSnapshot {
  return {
    status,
    dormitories: [],
    classes: [],
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolvePlacementOptions(
  signal: AbortSignal,
): Promise<PlacementOptionsSnapshot | 'unauthenticated' | null> {
  try {
    const response = await fetchStudentPlacementOptions(signal)
    if (signal.aborted) {
      return null
    }
    return {
      status: 'ready',
      dormitories: response.data.dormitories,
      classes: response.data.classes,
      requestId: response.meta.requestId || null,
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
      if (error.status === 401) {
        return 'unauthenticated'
      }
      if (error.status === 403) {
        return {
          status: 'forbidden',
          dormitories: [],
          classes: [],
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        status: 'error',
        dormitories: [],
        classes: [],
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      dormitories: [],
      classes: [],
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat opsi asrama dan kelas penempatan.',
    }
  }
}

export interface UseStudentPlacementOptionsResult
  extends PlacementOptionsSnapshot {
  retry: () => Promise<void>
}

export function useStudentPlacementOptions(
  enabled: boolean,
  onUnauthenticated?: () => void,
): UseStudentPlacementOptionsResult {
  const [prevEnabled, setPrevEnabled] = useState(enabled)
  const [snapshot, setSnapshot] = useState<PlacementOptionsSnapshot>(() =>
    createEmptySnapshot(enabled ? 'loading' : 'idle'),
  )

  if (prevEnabled !== enabled) {
    setPrevEnabled(enabled)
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
    const next = await resolvePlacementOptions(controller.signal)
    if (!mountedRef.current || activeControllerRef.current !== controller) {
      return
    }
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) {
      setSnapshot(next)
    }
  }, [enabled])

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
    void resolvePlacementOptions(controller.signal).then((next) => {
      if (!mountedRef.current || activeControllerRef.current !== controller) {
        return
      }
      if (next === 'unauthenticated') {
        onUnauthenticatedRef.current?.()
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
  }, [enabled])

  return {
    ...snapshot,
    retry: executeFetch,
  }
}
