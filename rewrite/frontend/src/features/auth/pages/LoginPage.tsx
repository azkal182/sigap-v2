import { School, Shield } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { ServiceStatusCard } from '@/features/system'
import { LoginForm } from '../components/LoginForm'
import { useAuthSession } from '../hooks/use-auth-session'

export function LoginPage() {
  const { login, isSubmittingLogin, noticeMessage } = useAuthSession()

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <header className="sticky top-0 z-20 border-b border-border/80 bg-card/95 backdrop-blur-xs">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-3.5 sm:px-8">
          <div className="flex items-center gap-3">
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

          <div className="hidden items-center gap-2 text-xs text-muted-foreground sm:flex">
            <Shield aria-hidden="true" size={14} className="text-primary" />
            <span>Akses Operasional Terverifikasi</span>
          </div>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-6xl flex-1 flex-col justify-between gap-8 px-5 py-8 sm:px-8 sm:py-10">
        <div className="space-y-8">
          <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-5 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-semibold tracking-wider text-primary uppercase">
                SIGAP AKADEMIK
              </p>
              <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
                Selamat datang di SIGAP
              </h1>
            </div>
            <p className="max-w-md text-xs leading-relaxed text-muted-foreground sm:text-right">
              Layanan akademik terpadu untuk mendukung kegiatan belajar,
              kesehatan, dan keamanan keluar–kembali santri.
            </p>
          </div>

          <LoginForm
            onLogin={login}
            isSubmitting={isSubmittingLogin}
            noticeMessage={noticeMessage}
          />
        </div>

        <div className="pt-2">
          <ServiceStatusCard />
        </div>
      </main>
    </div>
  )
}
