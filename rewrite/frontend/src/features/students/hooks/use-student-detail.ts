import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiClientError } from '@/lib/api-client'
import { fetchStudentDetail, type Student } from '../api/students'

export type StudentDetailStatus =
  | 'loading'
  | 'ready'
  | 'forbidden'
  | 'not-found'
  | 'unauthenticated'
  | 'error'

export interface UseStudentDetailResult {
  status: StudentDetailStatus
  student: Student | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  retry: () => Promise<void>
}

interface StudentDetailSnapshot {
  status: StudentDetailStatus
  student: Student | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

function createLoadingSnapshot(): StudentDetailSnapshot {
  return {
    status: 'loading',
    student: null,
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }
}

async function resolveStudentDetailSnapshot(
  studentId: string,
  signal: AbortSignal,
): Promise<StudentDetailSnapshot | null> {
  if (!studentId.trim()) {
    return {
      status: 'not-found',
      student: null,
      requestId: null,
      errorCode: 'NOT_FOUND',
      errorMessage: 'Identitas santri tidak valid.',
    }
  }
  try {
    const response = await fetchStudentDetail(studentId, signal)
    if (signal.aborted) {
      return null
    }
    return {
      status: 'ready',
      student: response.data,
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
          student: null,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      if (error.status === 403) {
        return {
          status: 'forbidden',
          student: null,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      if (error.status === 404 || error.status === 400) {
        return {
          status: 'not-found',
          student: null,
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        status: 'error',
        student: null,
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      student: null,
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat detail santri.',
    }
  }
}

export function useStudentDetail(
  studentId: string,
  onUnauthenticated?: () => void,
): UseStudentDetailResult {
  const [prevStudentId, setPrevStudentId] = useState(studentId)
  const [snapshot, setSnapshot] = useState<StudentDetailSnapshot>(
    createLoadingSnapshot,
  )

  if (prevStudentId !== studentId) {
    setPrevStudentId(studentId)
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
    const next = await resolveStudentDetailSnapshot(id, controller.signal)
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
    void resolveStudentDetailSnapshot(studentId, controller.signal).then(
      (next) => {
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
      },
    )
    return () => {
      mountedRef.current = false
      activeControllerRef.current?.abort()
      activeControllerRef.current = null
    }
  }, [studentId])

  const retry = useCallback(async () => {
    await executeFetch(studentId)
  }, [executeFetch, studentId])

  return {
    status: snapshot.status,
    student: snapshot.student,
    requestId: snapshot.requestId,
    errorCode: snapshot.errorCode,
    errorMessage: snapshot.errorMessage,
    retry,
  }
}
