import { School } from 'lucide-react'
import { ServiceStatusCard } from '@/features/system'

export function App() {
  return (
    <div className="min-h-screen bg-background text-foreground">
      <header className="border-b border-border bg-card">
        <div className="mx-auto flex max-w-5xl items-center gap-3 px-5 py-5 sm:px-8">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-emerald-900 text-white">
            <School aria-hidden="true" size={20} />
          </div>
          <div>
            <p className="font-semibold tracking-tight">SIGAP</p>
            <p className="text-xs text-muted-foreground">Akademik</p>
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-5xl px-5 py-14 sm:px-8">
        <div className="max-w-xl">
          <p className="mb-3 text-sm font-semibold text-emerald-700">
            SIGAP AKADEMIK
          </p>
          <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">
            Selamat datang di SIGAP
          </h1>
          <p className="mt-4 leading-7 text-muted-foreground">
            Layanan akademik untuk mendukung kegiatan belajar dan pendampingan
            santri.
          </p>
          <ServiceStatusCard />
        </div>
      </main>
    </div>
  )
}
