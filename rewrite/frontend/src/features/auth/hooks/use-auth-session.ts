import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { ApiClientError, setCsrfToken } from '@/lib/api-client'
import {
  changeCurrentPassword,
  fetchCurrentSession,
  loginWithCredentials,
  logoutCurrentSession,
  type AuthUser,
  type ChangePasswordRequest,
  type LoginRequest,
} from '../api/auth'

export type AuthStatus =
  | 'checking'
  | 'unauthenticated'
  | 'authenticated'
  | 'unavailable'

export interface ActionFeedback {
  errorMessage: string | null
  errorCode: string | null
  requestId: string | null
}

export interface UseAuthSessionResult {
  status: AuthStatus
  user: AuthUser | null
  csrfToken: string | null
  requestId: string | null
  errorCode: string | null
  statusMessage: string | null
  noticeMessage: string | null
  logoutError: ActionFeedback | null
  clearLogoutError: () => void
  isSubmittingLogin: boolean
  isSubmittingLogout: boolean
  isSubmittingPassword: boolean
  refreshSession: () => Promise<void>
  login: (input: LoginRequest) => Promise<ActionFeedback>
  logout: () => Promise<ActionFeedback>
  changePassword: (input: ChangePasswordRequest) => Promise<ActionFeedback>
}

interface SessionSnapshot {
  status: AuthStatus
  user: AuthUser | null
  csrfToken: string | null
  requestId: string | null
  errorCode: string | null
  statusMessage: string | null
  noticeMessage: string | null
}

type ActiveMutation = 'login' | 'logout' | 'password' | null

async function resolveSessionSnapshot(
  signal: AbortSignal,
): Promise<SessionSnapshot | null> {
  try {
    const response = await fetchCurrentSession(signal)
    if (signal.aborted) {
      return null
    }
    return {
      status: 'authenticated',
      user: response.data.user,
      csrfToken: response.data.csrfToken,
      requestId: response.meta.requestId || null,
      errorCode: null,
      statusMessage: null,
      noticeMessage: null,
    }
  } catch (error) {
    if (signal.aborted) {
      return null
    }
    if (error instanceof DOMException && error.name === 'AbortError') {
      return null
    }
    setCsrfToken(null)
    if (error instanceof ApiClientError && error.status === 401) {
      return {
        status: 'unauthenticated',
        user: null,
        csrfToken: null,
        requestId: error.requestId,
        errorCode: error.code,
        statusMessage: null,
        noticeMessage: null,
      }
    }
    if (error instanceof ApiClientError) {
      return {
        status: 'unavailable',
        user: null,
        csrfToken: null,
        requestId: error.requestId,
        errorCode: error.code,
        statusMessage: error.message,
        noticeMessage: null,
      }
    }
    return {
      status: 'unavailable',
      user: null,
      csrfToken: null,
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      statusMessage: 'Layanan autentikasi belum tersedia.',
      noticeMessage: null,
    }
  }
}

export function useAuthSessionController(): UseAuthSessionResult {
  const [snapshot, setSnapshot] = useState<SessionSnapshot>({
    status: 'checking',
    user: null,
    csrfToken: null,
    requestId: null,
    errorCode: null,
    statusMessage: null,
    noticeMessage: null,
  })
  const [logoutError, setLogoutError] = useState<ActionFeedback | null>(null)
  const [isSubmittingLogin, setIsSubmittingLogin] = useState(false)
  const [isSubmittingLogout, setIsSubmittingLogout] = useState(false)
  const [isSubmittingPassword, setIsSubmittingPassword] = useState(false)

  const checkControllerRef = useRef<AbortController | null>(null)
  const actionControllerRef = useRef<AbortController | null>(null)
  const activeMutationRef = useRef<ActiveMutation>(null)
  const mountedRef = useRef(true)

  const clearLogoutError = useCallback(() => {
    setLogoutError(null)
  }, [])

  const refreshSession = useCallback(async () => {
    checkControllerRef.current?.abort()
    if (!mountedRef.current) {
      return
    }
    const controller = new AbortController()
    checkControllerRef.current = controller
    setSnapshot((prev) => ({
      ...prev,
      status: 'checking',
      errorCode: null,
      statusMessage: null,
    }))
    const next = await resolveSessionSnapshot(controller.signal)
    if (
      next &&
      mountedRef.current &&
      checkControllerRef.current === controller
    ) {
      setSnapshot(next)
    }
  }, [])

  useEffect(() => {
    mountedRef.current = true
    const controller = new AbortController()
    checkControllerRef.current = controller
    void resolveSessionSnapshot(controller.signal).then((next) => {
      if (
        next &&
        mountedRef.current &&
        checkControllerRef.current === controller
      ) {
        setSnapshot(next)
      }
    })
    return () => {
      mountedRef.current = false
      checkControllerRef.current?.abort()
      checkControllerRef.current = null
      actionControllerRef.current?.abort()
      actionControllerRef.current = null
      activeMutationRef.current = null
      setCsrfToken(null)
    }
  }, [])

  const login = useCallback(
    async (input: LoginRequest): Promise<ActionFeedback> => {
      if (activeMutationRef.current !== null) {
        return {
          errorMessage: 'Permintaan lain sedang diproses.',
          errorCode: 'CONFLICT',
          requestId: null,
        }
      }
      const controller = new AbortController()
      actionControllerRef.current = controller
      activeMutationRef.current = 'login'
      setIsSubmittingLogin(true)
      setLogoutError(null)
      try {
        const response = await loginWithCredentials(input, controller.signal)
        if (
          mountedRef.current &&
          actionControllerRef.current === controller
        ) {
          setSnapshot({
            status: 'authenticated',
            user: response.data.user,
            csrfToken: response.data.csrfToken,
            requestId: response.meta.requestId || null,
            errorCode: null,
            statusMessage: null,
            noticeMessage: null,
          })
        }
        return {
          errorMessage: null,
          errorCode: null,
          requestId: response.meta.requestId || null,
        }
      } catch (error) {
        if (
          controller.signal.aborted ||
          (error instanceof DOMException && error.name === 'AbortError')
        ) {
          return {
            errorMessage: null,
            errorCode: null,
            requestId: null,
          }
        }
        if (error instanceof ApiClientError) {
          return {
            errorMessage: error.message,
            errorCode: error.code,
            requestId: error.requestId,
          }
        }
        return {
          errorMessage: 'Gagal memproses login.',
          errorCode: 'SERVICE_UNAVAILABLE',
          requestId: null,
        }
      } finally {
        if (actionControllerRef.current === controller) {
          actionControllerRef.current = null
          activeMutationRef.current = null
        }
        if (mountedRef.current) {
          setIsSubmittingLogin(false)
        }
      }
    },
    [],
  )

  const logout = useCallback(async (): Promise<ActionFeedback> => {
    if (activeMutationRef.current !== null) {
      return {
        errorMessage: 'Permintaan lain sedang diproses.',
        errorCode: 'CONFLICT',
        requestId: null,
      }
    }

    const token = snapshot.csrfToken
    if (!token) {
      setCsrfToken(null)
      setLogoutError(null)
      setSnapshot((prev) => ({
        ...prev,
        status: 'unauthenticated',
        user: null,
        csrfToken: null,
      }))
      return {
        errorMessage: null,
        errorCode: null,
        requestId: null,
      }
    }

    const controller = new AbortController()
    actionControllerRef.current = controller
    activeMutationRef.current = 'logout'
    setIsSubmittingLogout(true)
    setLogoutError(null)
    try {
      const response = await logoutCurrentSession(token, controller.signal)
      if (mountedRef.current && actionControllerRef.current === controller) {
        setLogoutError(null)
        setSnapshot({
          status: 'unauthenticated',
          user: null,
          csrfToken: null,
          requestId: response.meta.requestId || null,
          errorCode: null,
          statusMessage: null,
          noticeMessage: 'Anda telah keluar dari sesi.',
        })
      }
      return {
        errorMessage: null,
        errorCode: null,
        requestId: response.meta.requestId || null,
      }
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return {
          errorMessage: null,
          errorCode: null,
          requestId: null,
        }
      }
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          setCsrfToken(null)
          if (mountedRef.current) {
            setLogoutError(null)
            setSnapshot({
              status: 'unauthenticated',
              user: null,
              csrfToken: null,
              requestId: error.requestId,
              errorCode: error.code,
              statusMessage: null,
              noticeMessage: 'Sesi telah berakhir. Silakan masuk kembali.',
            })
          }
          return {
            errorMessage: null,
            errorCode: error.code,
            requestId: error.requestId,
          }
        }
        const feedback: ActionFeedback = {
          errorMessage: error.message,
          errorCode: error.code,
          requestId: error.requestId,
        }
        if (mountedRef.current && actionControllerRef.current === controller) {
          setLogoutError(feedback)
        }
        return feedback
      }
      const feedback: ActionFeedback = {
        errorMessage: 'Gagal keluar dari sesi.',
        errorCode: 'SERVICE_UNAVAILABLE',
        requestId: null,
      }
      if (mountedRef.current && actionControllerRef.current === controller) {
        setLogoutError(feedback)
      }
      return feedback
    } finally {
      if (actionControllerRef.current === controller) {
        actionControllerRef.current = null
        activeMutationRef.current = null
      }
      if (mountedRef.current) {
        setIsSubmittingLogout(false)
      }
    }
  }, [snapshot.csrfToken])

  const changePassword = useCallback(
    async (input: ChangePasswordRequest): Promise<ActionFeedback> => {
      if (activeMutationRef.current !== null) {
        return {
          errorMessage: 'Permintaan lain sedang diproses.',
          errorCode: 'CONFLICT',
          requestId: null,
        }
      }

      const token = snapshot.csrfToken
      if (!token) {
        return {
          errorMessage: 'Sesi tidak ditemukan. Silakan masuk kembali.',
          errorCode: 'UNAUTHENTICATED',
          requestId: null,
        }
      }

      const controller = new AbortController()
      actionControllerRef.current = controller
      activeMutationRef.current = 'password'
      setIsSubmittingPassword(true)
      setLogoutError(null)
      try {
        const response = await changeCurrentPassword(
          input,
          token,
          controller.signal,
        )
        if (mountedRef.current && actionControllerRef.current === controller) {
          setLogoutError(null)
          setSnapshot({
            status: 'unauthenticated',
            user: null,
            csrfToken: null,
            requestId: response.meta.requestId || null,
            errorCode: null,
            statusMessage: null,
            noticeMessage:
              'Password berhasil diperbarui. Silakan masuk kembali dengan password baru Anda.',
          })
        }
        return {
          errorMessage: null,
          errorCode: null,
          requestId: response.meta.requestId || null,
        }
      } catch (error) {
        if (
          controller.signal.aborted ||
          (error instanceof DOMException && error.name === 'AbortError')
        ) {
          return {
            errorMessage: null,
            errorCode: null,
            requestId: null,
          }
        }
        if (error instanceof ApiClientError) {
          return {
            errorMessage: error.message,
            errorCode: error.code,
            requestId: error.requestId,
          }
        }
        return {
          errorMessage: 'Gagal memperbarui password.',
          errorCode: 'SERVICE_UNAVAILABLE',
          requestId: null,
        }
      } finally {
        if (actionControllerRef.current === controller) {
          actionControllerRef.current = null
          activeMutationRef.current = null
        }
        if (mountedRef.current) {
          setIsSubmittingPassword(false)
        }
      }
    },
    [snapshot.csrfToken],
  )

  return useMemo(
    () => ({
      status: snapshot.status,
      user: snapshot.user,
      csrfToken: snapshot.csrfToken,
      requestId: snapshot.requestId,
      errorCode: snapshot.errorCode,
      statusMessage: snapshot.statusMessage,
      noticeMessage: snapshot.noticeMessage,
      logoutError,
      clearLogoutError,
      isSubmittingLogin,
      isSubmittingLogout,
      isSubmittingPassword,
      refreshSession,
      login,
      logout,
      changePassword,
    }),
    [
      snapshot,
      logoutError,
      clearLogoutError,
      isSubmittingLogin,
      isSubmittingLogout,
      isSubmittingPassword,
      refreshSession,
      login,
      logout,
      changePassword,
    ],
  )
}

export const AuthSessionContext = createContext<UseAuthSessionResult | null>(
  null,
)

export function useAuthSession(): UseAuthSessionResult {
  const context = useContext(AuthSessionContext)
  if (!context) {
    throw new Error('useAuthSession must be used within AuthSessionProvider')
  }
  return context
}
