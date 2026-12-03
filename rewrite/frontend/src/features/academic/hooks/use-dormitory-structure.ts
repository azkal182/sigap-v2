import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError } from '@/lib/api-client'
import {
  fetchDormitoryDetail,
  fetchDormitoryStructure,
  type AcademicStructure,
  type DormitoryItem,
} from '../api/academic'

export type DormitoryStructureStatus =
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'not-found'
  | 'error'

interface DormitoryStructureSnapshot {
  status: DormitoryStructureStatus
  dormitory: DormitoryItem | null
  structure: AcademicStructure | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function emptySnapshot(
  status: DormitoryStructureStatus,
): DormitoryStructureSnapshot {
  return {
    status,
    dormitory: null,
    structure: null,
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveDormitoryAndStructure(
  id: string,
  signal: AbortSignal,
): Promise<DormitoryStructureSnapshot | 'unauthenticated' | null> {
  if (!id.trim()) {
    return {
      status: 'not-found',
      dormitory: null,
      structure: null,
      requestId: null,
      errorCode: 'NOT_FOUND',
      errorMessage: 'Asrama tidak ditemukan.',
    }
  }
  try {
    const [detailRes, structureRes] = await Promise.all([
      fetchDormitoryDetail(id, signal),
      fetchDormitoryStructure(id, signal),
    ])
    if (signal.aborted) {
      return null
    }
    return {
      status: 'ready',
      dormitory: detailRes.data,
      structure: structureRes.data,
      requestId: structureRes.meta.requestId || detailRes.meta.requestId || null,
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
          dormitory: null,
          structure: null,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      if (error.status === 404) {
        return {
          status: 'not-found',
          dormitory: null,
          structure: null,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        status: 'error',
        dormitory: null,
        structure: null,
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      dormitory: null,
      structure: null,
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat detail dan struktur asrama.',
    }
  }
}

export interface UseDormitoryStructureResult
  extends DormitoryStructureSnapshot {
  retry: () => Promise<void>
}

export function useDormitoryStructure(
  dormitoryId: string,
  onUnauthenticated?: () => void,
): UseDormitoryStructureResult {
  const [prevId, setPrevId] = useState(dormitoryId)
  const [snapshot, setSnapshot] = useState<DormitoryStructureSnapshot>(() =>
    emptySnapshot('loading'),
  )

  if (prevId !== dormitoryId) {
    setPrevId(dormitoryId)
    setSnapshot(emptySnapshot('loading'))
  }

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const executeFetch = useCallback(async () => {
    controllerRef.current?.abort()
    if (!mountedRef.current) {
      return
    }
    const controller = new AbortController()
    controllerRef.current = controller
    setSnapshot(emptySnapshot('loading'))
    const next = await resolveDormitoryAndStructure(
      dormitoryId,
      controller.signal,
    )
    if (!mountedRef.current || controllerRef.current !== controller) {
      return
    }
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) {
      setSnapshot(next)
    }
  }, [dormitoryId])

  useEffect(() => {
    mountedRef.current = true
    const controller = new AbortController()
    controllerRef.current = controller
    void resolveDormitoryAndStructure(dormitoryId, controller.signal).then(
      (next) => {
        if (!mountedRef.current || controllerRef.current !== controller) {
          return
        }
        if (next === 'unauthenticated') {
          onUnauthenticatedRef.current?.()
          return
        }
        if (next) {
          setSnapshot(next)
        }
      },
    )
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
      controllerRef.current = null
    }
  }, [dormitoryId])

  return {
    ...snapshot,
    retry: executeFetch,
  }
}
