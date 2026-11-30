import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  BookOpenCheck,
  CheckCircle2,
  Eye,
  EyeOff,
  HeartPulse,
  KeyRound,
  Lock,
  ShieldCheck,
  UserCheck,
} from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Separator } from '@/components/ui/separator'
import type { LoginRequest } from '../api/auth'
import type { ActionFeedback } from '../hooks/use-auth-session'
import { loginSchema } from '../schemas/auth-validation'

export interface LoginFormProps {
  onLogin: (input: LoginRequest) => Promise<ActionFeedback>
  isSubmitting: boolean
  noticeMessage?: string | null
}

const OPERATIONAL_DOMAINS = [
  {
    icon: BookOpenCheck,
    title: 'Akademik, Fan & Kelas',
    description:
      'Pengelolaan struktur asrama, jadwal pelajaran, pengajar pengganti, absensi, dan evaluasi SKS.',
  },
  {
    icon: ShieldCheck,
    title: 'Keamanan Keluar–Kembali',
    description:
      'Pencatatan aktual santri keluar dan kembali ke pondok yang terhubung dengan pilihan awal izin belajar.',
  },
  {
    icon: HeartPulse,
    title: 'Unit Kesehatan Santri (UKS)',
    description:
      'Pendataan kunjungan, rawat inap, dan waktu kembali ke kamar dengan perlindungan kerahasiaan keluhan medis.',
  },
] as const

export function LoginForm({
  onLogin,
  isSubmitting,
  noticeMessage,
}: LoginFormProps) {
  const [showPassword, setShowPassword] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [errorCode, setErrorCode] = useState<string | null>(null)
  const [requestId, setRequestId] = useState<string | null>(null)

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<LoginRequest>({
    resolver: zodResolver(loginSchema),
    defaultValues: {
      username: '',
      password: '',
    },
  })

  const onSubmit = async (values: LoginRequest) => {
    setErrorMessage(null)
    setErrorCode(null)
    setRequestId(null)
    const feedback = await onLogin(values)
    if (feedback.errorMessage) {
      setErrorMessage(feedback.errorMessage)
      setErrorCode(feedback.errorCode)
      setRequestId(feedback.requestId)
    }
  }

  return (
    <section
      aria-label="Masuk pengguna operasional"
      className="grid gap-6 lg:grid-cols-12 lg:items-stretch"
    >
      <div className="flex flex-col justify-between rounded-2xl border border-emerald-900/15 bg-gradient-to-br from-emerald-950 via-emerald-900 to-teal-950 p-6 text-white shadow-sm sm:p-8 lg:col-span-7">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-400/25 bg-emerald-900/60 px-3 py-1 text-xs font-medium text-emerald-100">
            <UserCheck aria-hidden="true" size={14} />
            <span>Portal Operasional Terpadu</span>
          </div>

          <h2 className="mt-5 text-2xl font-semibold tracking-tight text-white sm:text-3xl">
            Sistem Informasi Akademik, Keamanan & Pendampingan Santri
          </h2>
          <p className="mt-3 max-w-xl text-sm leading-relaxed text-emerald-100/85">
            Dirancang khusus bagi pengajar, pengurus akademik, petugas keamanan,
            dan petugas UKS dengan pemisahan cakupan akses putra–putri yang
            terverifikasi di server.
          </p>

          <div className="mt-7 grid gap-3.5">
            {OPERATIONAL_DOMAINS.map((domain) => {
              const Icon = domain.icon
              return (
                <div
                  key={domain.title}
                  className="flex items-start gap-3.5 rounded-xl border border-white/10 bg-white/5 p-3.5 backdrop-blur-xs"
                >
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-400/15 text-emerald-200">
                    <Icon aria-hidden="true" size={18} />
                  </div>
                  <div>
                    <h3 className="text-sm font-medium text-white">
                      {domain.title}
                    </h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-emerald-100/75">
                      {domain.description}
                    </p>
                  </div>
                </div>
              )
            })}
          </div>
        </div>

        <div className="mt-8 border-t border-white/10 pt-4 text-xs text-emerald-100/75">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span>Khusus petugas & pengajar berwenang (bukan portal santri)</span>
            <span className="font-mono text-[11px] text-emerald-200/90">
              Sesi HttpOnly · Proteksi CSRF
            </span>
          </div>
        </div>
      </div>

      <Card className="flex flex-col justify-between shadow-sm lg:col-span-5">
        <CardHeader className="space-y-1.5 border-b border-border/70 pb-5">
          <div className="flex items-center justify-between">
            <div className="flex size-10 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <KeyRound aria-hidden="true" size={20} />
            </div>
            <Badge variant="outline">Akses Operasional</Badge>
          </div>
          <CardTitle className="pt-2 text-xl font-semibold tracking-tight">
            Masuk ke Akun Anda
          </CardTitle>
          <CardDescription>
            Masukkan username dan password operasional Anda untuk membuka sesi
            kerja.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-4 pt-2">
          {noticeMessage && !errorMessage && (
            <div
              role="status"
              aria-live="polite"
              className="flex items-start gap-2.5 rounded-lg border border-emerald-200 bg-emerald-50/90 p-3.5 text-sm text-emerald-950"
            >
              <CheckCircle2
                aria-hidden="true"
                className="mt-0.5 shrink-0 text-emerald-700"
                size={17}
              />
              <span className="leading-snug">{noticeMessage}</span>
            </div>
          )}

          {errorMessage && (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
                <span>Autentikasi Gagal</span>
                {errorCode && (
                  <span className="rounded bg-destructive/15 px-1.5 py-0.5 font-mono text-[11px]">
                    {errorCode}
                  </span>
                )}
              </AlertTitle>
              <AlertDescription>
                <p>{errorMessage}</p>
                {requestId && (
                  <p className="mt-1.5 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}

          <form
            className="space-y-4"
            onSubmit={(e) => void handleSubmit(onSubmit)(e)}
            noValidate
          >
            <div className="space-y-1.5">
              <Label htmlFor="login-username">Username</Label>
              <Input
                id="login-username"
                type="text"
                placeholder="Contoh: ustadz.ahmad"
                autoComplete="username"
                className="h-9"
                aria-invalid={Boolean(errors.username)}
                aria-describedby={
                  errors.username ? 'login-username-error' : undefined
                }
                disabled={isSubmitting}
                {...register('username')}
              />
              {errors.username?.message && (
                <p
                  id="login-username-error"
                  className="text-xs font-medium text-destructive"
                >
                  {errors.username.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="login-password">Password</Label>
              <div className="relative">
                <Input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  placeholder="Masukkan password Anda"
                  autoComplete="current-password"
                  className="h-9 pr-9"
                  aria-invalid={Boolean(errors.password)}
                  aria-describedby={
                    errors.password ? 'login-password-error' : undefined
                  }
                  disabled={isSubmitting}
                  {...register('password')}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute inset-y-0 right-0 flex items-center px-2.5 text-muted-foreground hover:text-foreground focus-visible:outline-none"
                  aria-label={
                    showPassword
                      ? 'Sembunyikan kata sandi'
                      : 'Tampilkan kata sandi'
                  }
                  tabIndex={-1}
                >
                  {showPassword ? (
                    <EyeOff aria-hidden="true" size={16} />
                  ) : (
                    <Eye aria-hidden="true" size={16} />
                  )}
                </button>
              </div>
              {errors.password?.message && (
                <p
                  id="login-password-error"
                  className="text-xs font-medium text-destructive"
                >
                  {errors.password.message}
                </p>
              )}
            </div>

            <div className="pt-1">
              <Button
                type="submit"
                size="lg"
                className="w-full font-semibold"
                disabled={isSubmitting}
              >
                <Lock aria-hidden="true" size={16} />
                {isSubmitting ? 'Memproses…' : 'Masuk'}
              </Button>
            </div>
          </form>
        </CardContent>

        <CardFooter className="flex-col items-start gap-2 text-xs text-muted-foreground">
          <div className="flex w-full items-center justify-between">
            <span>Masa berlaku sesi: maks. 8 jam</span>
            <span>Seluruh aktivitas tercatat</span>
          </div>
          <Separator />
          <p className="leading-relaxed">
            Jika Anda mengalami kendala kredensial atau akun belum diaktifkan,
            hubungi administrator operasional SIGAP.
          </p>
        </CardFooter>
      </Card>
    </section>
  )
}
