import {
  BookOpenCheck,
  HeartPulse,
  School,
  ShieldCheck,
  UserCheck,
} from 'lucide-react'
import { ServiceStatusCard } from '@/features/system'
import { LoginForm } from '../components/LoginForm'
import { useAuthSession } from '../hooks/use-auth-session'

const OPERATIONAL_DOMAINS = [
  {
    icon: BookOpenCheck,
    title: 'Akademik & Absensi Harian',
    description:
      'Pengelolaan jadwal pelajaran, pengajar pengganti, absensi kelas, dan evaluasi SKS terpadu.',
  },
  {
    icon: ShieldCheck,
    title: 'Keamanan Keluar & Pulang',
    description:
      'Pencatatan izin keluar sementara maupun pulang ke rumah serta perpanjangan rencana kembali.',
  },
  {
    icon: HeartPulse,
    title: 'Unit Kesehatan Santri (UKS)',
    description:
      'Pendataan kunjungan dan rawat inap santri dengan perlindungan kerahasiaan keluhan medis.',
  },
] as const

export function LoginPage() {
  const { login, isSubmittingLogin, noticeMessage } = useAuthSession()

  return (
    <div className="grid min-h-screen bg-background text-foreground lg:grid-cols-2">
      {/* Panel Branding Kiri (Desktop) */}
      <aside className="relative hidden flex-col justify-between overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex xl:p-14">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 -right-24 size-80 rounded-full bg-sidebar-primary/20 blur-3xl"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-28 -left-20 size-72 rounded-full bg-black/15 blur-3xl"
        />

        <div className="relative z-10 flex items-center gap-3">
          <div className="flex size-10 items-center justify-center rounded-xl bg-sidebar-primary text-sidebar-primary-foreground shadow-sm">
            <School aria-hidden="true" size={20} />
          </div>
          <div>
            <p className="text-base font-semibold tracking-tight">
              SIGAP Akademik
            </p>
            <p className="text-xs text-sidebar-foreground/75">
              Sistem Informasi Akademik, Keamanan &amp; UKS Pondok
            </p>
          </div>
        </div>

        <div className="relative z-10 my-auto max-w-lg py-10">
          <div className="inline-flex items-center gap-2 rounded-full border border-sidebar-border bg-sidebar-accent px-3 py-1 text-xs font-medium text-sidebar-accent-foreground">
            <UserCheck aria-hidden="true" size={14} />
            <span>Portal Operasional Terpadu</span>
          </div>

          <h1 className="mt-5 text-3xl font-semibold tracking-tight xl:text-4xl">
            Satu portal untuk operasional harian pondok
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-sidebar-foreground/80">
            Dirancang khusus bagi pengajar, pengurus akademik, petugas keamanan,
            dan petugas UKS dengan pemisahan cakupan akses putra–putri yang
            terverifikasi.
          </p>

          <div className="mt-8 space-y-3">
            {OPERATIONAL_DOMAINS.map((domain) => {
              const Icon = domain.icon
              return (
                <div
                  key={domain.title}
                  className="flex items-start gap-3.5 rounded-xl border border-sidebar-border bg-sidebar-accent/55 p-3.5"
                >
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary/20 text-sidebar-primary">
                    <Icon aria-hidden="true" size={18} />
                  </div>
                  <div>
                    <h2 className="text-sm font-medium text-sidebar-foreground">
                      {domain.title}
                    </h2>
                    <p className="mt-0.5 text-xs leading-relaxed text-sidebar-foreground/75">
                      {domain.description}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="relative z-10 border-t border-sidebar-border pt-4 text-xs text-sidebar-foreground/75">
          Khusus pengajar &amp; petugas berwenang (bukan portal santri)
        </div>
      </aside>

      {/* Panel Form Login Kanan (Selalu tampil pertama di mobile & tengah di desktop) */}
      <main className="flex flex-col justify-between px-5 py-6 sm:px-10 sm:py-8">
        {/* Identitas ringkas khusus mobile */}
        <div className="flex items-center gap-2.5 lg:invisible">
          <div className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-2xs">
            <School aria-hidden="true" size={18} />
          </div>
          <div>
            <p className="text-sm font-semibold tracking-tight">
              SIGAP Akademik
            </p>
            <p className="text-[11px] text-muted-foreground">
              Portal Operasional Pondok
            </p>
          </div>
        </div>

        <div className="mx-auto my-8 w-full max-w-sm">
          <LoginForm
            onLogin={login}
            isSubmitting={isSubmittingLogin}
            noticeMessage={noticeMessage}
          />
        </div>

        <div className="mx-auto w-full max-w-sm">
          <ServiceStatusCard compact />
        </div>
      </main>
    </div>
  )
}
