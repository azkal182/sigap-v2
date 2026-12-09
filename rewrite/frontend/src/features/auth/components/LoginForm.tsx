import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
} from 'lucide-react'
import { useForm } from 'react-hook-form'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { LoginRequest } from '../api/auth'
import type { ActionFeedback } from '../hooks/use-auth-session'
import { loginSchema } from '../schemas/auth-validation'

export interface LoginFormProps {
  onLogin: (input: LoginRequest) => Promise<ActionFeedback>
  isSubmitting: boolean
  noticeMessage?: string | null
}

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
    <section aria-label="Masuk pengguna operasional" className="space-y-6">
      <div className="space-y-1.5">
        <h2 className="text-2xl font-semibold tracking-tight text-foreground">
          Masuk ke Akun Anda
        </h2>
        <p className="text-sm text-muted-foreground">
          Masukkan username dan password operasional untuk membuka sesi kerja.
        </p>
      </div>

      {noticeMessage && !errorMessage && (
        <div
          role="status"
          aria-live="polite"
          className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/90 p-3.5 text-sm text-emerald-950 dark:border-emerald-900/60 dark:bg-emerald-950/50 dark:text-emerald-100"
        >
          <CheckCircle2
            aria-hidden="true"
            className="mt-0.5 shrink-0 text-emerald-700 dark:text-emerald-400"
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
        onKeyDown={(e) => {
          if (
            e.key === 'Enter' &&
            !e.nativeEvent.isComposing &&
            !isSubmitting &&
            e.target instanceof HTMLInputElement
          ) {
            e.preventDefault()
            void handleSubmit(onSubmit)()
          }
        }}
        noValidate
      >
        <div className="space-y-1.5">
          <Label htmlFor="login-username">Username</Label>
          <Input
            id="login-username"
            type="text"
            placeholder="Contoh: ustadz.ahmad"
            autoComplete="username"
            autoFocus
            className="h-10"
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
              className="h-10 pr-10"
              aria-invalid={Boolean(errors.password)}
              aria-describedby={
                errors.password ? 'login-password-error' : undefined
              }
              disabled={isSubmitting}
              {...register('password')}
            />
            <button
              type="button"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => setShowPassword((prev) => !prev)}
              className="absolute inset-y-0 right-0 flex items-center px-3 text-muted-foreground hover:text-foreground focus-visible:outline-none"
              aria-label={
                showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'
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
            className="h-10 w-full font-semibold"
            disabled={isSubmitting}
          >
            {isSubmitting ? (
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
            ) : (
              <Lock aria-hidden="true" className="size-4" />
            )}
            {isSubmitting ? 'Memproses…' : 'Masuk'}
          </Button>
        </div>
      </form>

      <p className="text-center text-xs leading-relaxed text-muted-foreground">
        Kendala akun atau lupa password? Hubungi administrator operasional
        SIGAP.
      </p>
    </section>
  )
}
