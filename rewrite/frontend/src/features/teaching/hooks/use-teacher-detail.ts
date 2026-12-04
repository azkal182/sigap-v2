import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError } from '@/lib/api-client'
import {
  fetchTeacherDetail,
  fetchTeacherSubstitute,
  type TeacherItem,
  type TeacherSubstitutePair,
} from '../api/teaching'

export type TeacherDetailStatus =
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'not-found'
  | 'error'

export type TeacherSubstituteReadStatus =
  | 'ready'
  | 'hidden-scope'
  | 'error'

interface TeacherDetailSnapshot {
  status: TeacherDetailStatus
  teacher: TeacherItem | null
  substituteStatus: TeacherSubstituteReadStatus
  substitute: TeacherSubstitutePair | null
  substituteErrorMessage: string | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function emptySnapshot(status: TeacherDetailStatus): TeacherDetailSnapshot {
  return {
    status,
    teacher: null,
    substituteStatus: 'ready',
    substitute: null,
    substituteErrorMessage: null,
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveTeacherDetail(
  id: string,
  signal: AbortSignal,
): Promise<TeacherDetailSnapshot | 'unauthenticated' | null> {
  if (!id.trim()) {
    return {
      ...emptySnapshot('not-found'),
      errorCode: 'NOT_FOUND',
      errorMessage: 'Pengajar tidak ditemukan.',
    }
  }
  try {
    const teacherRes = await fetchTeacherDetail(id, signal)
    if (signal.aborted) return null

    let substituteStatus: TeacherSubstituteReadStatus = 'ready'
    let substitute: TeacherSubstitutePair | null = null
    let substituteErrorMessage: string | null = null

    try {
      const subRes = await fetchTeacherSubstitute(id, signal)
      if (signal.aborted) return null
      substitute = subRes.data
    } catch (subErr) {
      if (
        signal.aborted ||
        (subErr instanceof DOMException && subErr.name === 'AbortError')
      ) {
        return null
      }
      if (subErr instanceof ApiClientError) {
        if (subErr.status === 401) return 'unauthenticated'
        if (subErr.status === 404 || subErr.status === 403) {
          substituteStatus = 'hidden-scope'
          substituteErrorMessage =
            'Pasangan pengajar pengganti berada di luar cakupan asrama Anda.'
        } else {
          substituteStatus = 'error'
          substituteErrorMessage = subErr.message
        }
      } else {
        substituteStatus = 'error'
        substituteErrorMessage = 'Gagal memuat pasangan pengajar pengganti.'
      }
    }

    return {
      status: 'ready',
      teacher: teacherRes.data,
      substituteStatus,
      substitute,
      substituteErrorMessage,
      requestId: teacherRes.meta.requestId || null,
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
      errorMessage: 'Gagal memuat detail pengajar.',
    }
  }
}

export interface UseTeacherDetailResult extends TeacherDetailSnapshot {
  retry: () => Promise<void>
}

export function useTeacherDetail(
  teacherId: string,
  onUnauthenticated?: () => void,
): UseTeacherDetailResult {
  const [prevId, setPrevId] = useState(teacherId)
  const [snapshot, setSnapshot] = useState<TeacherDetailSnapshot>(() =>
    emptySnapshot('loading'),
  )

  if (prevId !== teacherId) {
    setPrevId(teacherId)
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
    if (!mountedRef.current) return
    const controller = new AbortController()
    controllerRef.current = controller
    setSnapshot(emptySnapshot('loading'))
    const next = await resolveTeacherDetail(teacherId, controller.signal)
    if (!mountedRef.current || controllerRef.current !== controller) return
    if (next === 'unauthenticated') {
      onUnauthenticatedRef.current?.()
      return
    }
    if (next) setSnapshot(next)
  }, [teacherId])

  useEffect(() => {
    mountedRef.current = true
    const controller = new AbortController()
    controllerRef.current = controller
    void resolveTeacherDetail(teacherId, controller.signal).then((next) => {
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
  }, [teacherId])

  return {
    ...snapshot,
    retry: executeFetch,
  }
}
