import type { ReactNode } from 'react'
import { MyAccessContext, useMyAccessController } from '../hooks/use-my-access'

export function MyAccessProvider({ children }: { children: ReactNode }) {
  const access = useMyAccessController()
  return (
    <MyAccessContext.Provider value={access}>
      {children}
    </MyAccessContext.Provider>
  )
}
