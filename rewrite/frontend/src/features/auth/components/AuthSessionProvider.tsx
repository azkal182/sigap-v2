import type { ReactNode } from 'react'
import {
  AuthSessionContext,
  useAuthSessionController,
} from '../hooks/use-auth-session'

export function AuthSessionProvider({ children }: { children: ReactNode }) {
  const session = useAuthSessionController()
  return (
    <AuthSessionContext.Provider value={session}>
      {children}
    </AuthSessionContext.Provider>
  )
}
