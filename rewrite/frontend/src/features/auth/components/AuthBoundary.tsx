import { AlertCircle, Loader2, RefreshCw, School } from 'lucide-react'
import { Navigate, Outlet } from 'react-router'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useAuthSession } from '../hooks/use-auth-session'

function SessionGuardLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="border-b border-border/80 bg-card">
        <div className="mx-auto flex max-w-6xl items-center gap-3 px-5 py-3.5 sm:px-8">
          <div className="flex size-10 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
            <School aria-hidden="true" size={20} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <p className="text-base font-semibold tracking-tight">SIGAP</p>
              <Badge variant="secondary" className="text-[11px]">
                Akademik
              </Badge>
            </div>
            <p className="text-xs text-muted-foreground">
              Sistem Informasi Akademik, Keamanan & UKS Pondok
            </p>
          </div>
        </div>
      </header>
      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-between gap-8 px-5 py-8 sm:px-8 sm:py-10">
        {children}
      </main>
    </div>
  )
}

function SessionStatusScreen() {
  const { status, statusMessage, requestId, refreshSession } = useAuthSession()

  if (status === 'checking') {
    return (
      <SessionGuardLayout>
        <section aria-label="Sesi autentikasi">
          <Card className="shadow-xs">
            <CardHeader>
              <div className="flex items-center gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                  <Loader2
                    aria-hidden="true"
                    className="animate-spin"
                    size={20}
                  />
                </div>
                <div>
                  <CardTitle>Memeriksa sesi…</CardTitle>
                  <CardDescription>
                    Memvalidasi status sesi pengguna operasional dengan server
                    SIGAP.
                  </CardDescription>
                </div>
              </div>
            </CardHeader>
          </Card>
        </section>
      </SessionGuardLayout>
    )
  }

  return (
    <SessionGuardLayout>
      <section aria-label="Sesi autentikasi">
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <AlertCircle aria-hidden="true" size={20} />
              </div>
              <div>
                <CardTitle>Sesi Belum Dapat Diverifikasi</CardTitle>
                <CardDescription>
                  Server autentikasi belum dapat dijangkau atau sedang mengalami
                  gangguan.
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Button
                type="button"
                variant="outline"
                onClick={() => void refreshSession()}
              >
                <RefreshCw aria-hidden="true" size={16} />
                Periksa sesi lagi
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <div
              role="alert"
              className="rounded-lg border border-destructive/20 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive"
            >
              <p className="font-medium">
                {statusMessage ?? 'Layanan autentikasi belum siap.'}
              </p>
              {requestId && (
                <p className="mt-1 font-mono text-xs opacity-90">
                  ID permintaan: {requestId}
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      </section>
    </SessionGuardLayout>
  )
}

export function ProtectedRoute() {
  const { status, user } = useAuthSession()

  if (status === 'checking' || status === 'unavailable') {
    return <SessionStatusScreen />
  }

  if (status !== 'authenticated' || !user) {
    return <Navigate to="/login" replace />
  }

  return <Outlet />
}

export function GuestRoute() {
  const { status, user } = useAuthSession()

  if (status === 'checking' || status === 'unavailable') {
    return <SessionStatusScreen />
  }

  if (status === 'authenticated' && user) {
    return <Navigate to="/" replace />
  }

  return <Outlet />
}
