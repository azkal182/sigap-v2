import { useState } from 'react'
import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  BadgeCheck,
  Clock,
  Fingerprint,
  KeyRound,
  Lock,
  LogOut,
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
import type { AuthUser, ChangePasswordRequest } from '../api/auth'
import type { ActionFeedback } from '../hooks/use-auth-session'
import { changePasswordSchema } from '../schemas/auth-validation'

export interface SessionWorkspaceProps {
  user: AuthUser
  sessionRequestId: string | null
  logoutError?: ActionFeedback | null
  isSubmittingLogout: boolean
  isSubmittingPassword: boolean
  onLogout: () => Promise<ActionFeedback>
  onChangePassword: (input: ChangePasswordRequest) => Promise<ActionFeedback>
  defaultShowPasswordForm?: boolean
}

export function SessionWorkspace({
  user,
  sessionRequestId,
  logoutError,
  isSubmittingLogout,
  isSubmittingPassword,
  onLogout,
  onChangePassword,
  defaultShowPasswordForm = false,
}: SessionWorkspaceProps) {
  const [showPasswordForm, setShowPasswordForm] = useState(
    defaultShowPasswordForm,
  )
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [passwordRequestId, setPasswordRequestId] = useState<string | null>(
    null,
  )
  const [localLogoutError, setLocalLogoutError] =
    useState<ActionFeedback | null>(null)

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<ChangePasswordRequest>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: {
      currentPassword: '',
      newPassword: '',
    },
  })

  const initials =
    user.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'OP'

  const effectiveLogoutError = logoutError ?? localLogoutError

  const handleLogout = async () => {
    setLocalLogoutError(null)
    const feedback = await onLogout()
    if (feedback.errorMessage) {
      setLocalLogoutError(feedback)
    }
  }

  const onPasswordSubmit = async (values: ChangePasswordRequest) => {
    setPasswordError(null)
    setPasswordRequestId(null)
    const feedback = await onChangePassword(values)
    if (feedback.errorMessage) {
      setPasswordError(feedback.errorMessage)
      setPasswordRequestId(feedback.requestId)
    }
  }

  return (
    <section aria-label="Sesi pengguna aktif" className="space-y-6">
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3.5">
              <div
                aria-hidden="true"
                className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary text-base font-semibold text-primary-foreground shadow-xs"
              >
                {initials}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg font-semibold">
                    Sesi Operasional Aktif
                  </CardTitle>
                  <Badge variant="default" className="gap-1">
                    <BadgeCheck aria-hidden="true" size={12} />
                    Terautentikasi
                  </Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Identitas dan sesi diverifikasi oleh server melalui cookie{' '}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                    HttpOnly
                  </code>{' '}
                  dan token CSRF di memori.
                </CardDescription>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setShowPasswordForm((prev) => !prev)
                  setPasswordError(null)
                  reset()
                }}
                disabled={isSubmittingLogout || isSubmittingPassword}
              >
                <KeyRound aria-hidden="true" size={16} />
                {showPasswordForm ? 'Tutup Ubah Password' : 'Ubah Password'}
              </Button>
              <Button
                type="button"
                variant="destructive"
                onClick={() => void handleLogout()}
                disabled={isSubmittingLogout || isSubmittingPassword}
              >
                <LogOut aria-hidden="true" size={16} />
                {isSubmittingLogout ? 'Keluar…' : 'Keluar'}
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-5 pt-2">
          {effectiveLogoutError?.errorMessage && (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>Gagal Mengakhiri Sesi</AlertTitle>
              <AlertDescription>
                <p>{effectiveLogoutError.errorMessage}</p>
                {effectiveLogoutError.requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {effectiveLogoutError.requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}

          <dl className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-border/80 bg-muted/35 p-3.5">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <UserCheck aria-hidden="true" size={14} />
                <span>Nama Pengguna</span>
              </dt>
              <dd className="mt-1.5 text-sm font-semibold text-foreground">
                {user.name}
              </dd>
            </div>

            <div className="rounded-xl border border-border/80 bg-muted/35 p-3.5">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Fingerprint aria-hidden="true" size={14} />
                <span>Username</span>
              </dt>
              <dd className="mt-1.5 font-mono text-sm font-medium text-foreground">
                {user.username}
              </dd>
            </div>

            <div className="rounded-xl border border-border/80 bg-muted/35 p-3.5">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <ShieldCheck aria-hidden="true" size={14} />
                <span>Peran Operasional</span>
              </dt>
              <dd className="mt-1.5 flex items-center gap-2 text-sm font-semibold text-foreground">
                <span>{user.role ? user.role.name : 'Belum ditetapkan'}</span>
              </dd>
            </div>

            <div className="rounded-xl border border-border/80 bg-muted/35 p-3.5">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Clock aria-hidden="true" size={14} />
                <span>Keamanan Sesi</span>
              </dt>
              <dd className="mt-1.5 text-xs font-medium text-foreground">
                SameSite=Strict · Maks. 8 Jam
              </dd>
            </div>
          </dl>

          {showPasswordForm && (
            <>
              <Separator />
              <div className="rounded-xl border border-border bg-muted/20 p-5">
                <div className="flex items-start gap-3">
                  <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Lock aria-hidden="true" size={17} />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold">
                      Perubahan Password Sukarela
                    </h3>
                    <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
                      Masukkan password Anda saat ini dan password baru (8–72
                      byte, berbeda dari password lama). Demi keamanan, seluruh
                      sesi aktif akun Anda akan dicabut setelah perubahan
                      berhasil dan Anda perlu masuk kembali.
                    </p>
                  </div>
                </div>

                {passwordError && (
                  <Alert
                    variant="destructive"
                    className="mt-4 border-destructive/30 bg-destructive/5"
                  >
                    <AlertCircle aria-hidden="true" />
                    <AlertTitle>Perubahan Password Ditolak</AlertTitle>
                    <AlertDescription>
                      <p>{passwordError}</p>
                      {passwordRequestId && (
                        <p className="mt-1 font-mono text-xs opacity-90">
                          ID permintaan: {passwordRequestId}
                        </p>
                      )}
                    </AlertDescription>
                  </Alert>
                )}

                <form
                  className="mt-5 grid gap-4 sm:grid-cols-2"
                  onSubmit={(e) => void handleSubmit(onPasswordSubmit)(e)}
                  noValidate
                >
                  <div className="space-y-1.5">
                    <Label htmlFor="current-password">Password saat ini</Label>
                    <Input
                      id="current-password"
                      type="password"
                      placeholder="Masukkan password lama"
                      autoComplete="current-password"
                      className="h-9 bg-background"
                      aria-invalid={Boolean(errors.currentPassword)}
                      aria-describedby={
                        errors.currentPassword
                          ? 'current-password-error'
                          : undefined
                      }
                      disabled={isSubmittingPassword}
                      {...register('currentPassword')}
                    />
                    {errors.currentPassword?.message && (
                      <p
                        id="current-password-error"
                        className="text-xs font-medium text-destructive"
                      >
                        {errors.currentPassword.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="new-password">Password baru</Label>
                    <Input
                      id="new-password"
                      type="password"
                      placeholder="Minimal 8 karakter (maks. 72 byte)"
                      autoComplete="new-password"
                      className="h-9 bg-background"
                      aria-invalid={Boolean(errors.newPassword)}
                      aria-describedby={
                        errors.newPassword ? 'new-password-error' : undefined
                      }
                      disabled={isSubmittingPassword}
                      {...register('newPassword')}
                    />
                    {errors.newPassword?.message && (
                      <p
                        id="new-password-error"
                        className="text-xs font-medium text-destructive"
                      >
                        {errors.newPassword.message}
                      </p>
                    )}
                  </div>

                  <div className="sm:col-span-2">
                    <Button type="submit" disabled={isSubmittingPassword}>
                      <KeyRound aria-hidden="true" size={16} />
                      {isSubmittingPassword
                        ? 'Menyimpan…'
                        : 'Simpan Password Baru'}
                    </Button>
                  </div>
                </form>
              </div>
            </>
          )}
        </CardContent>

        <CardFooter className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="font-mono">ID Akun: {user.id}</span>
          {sessionRequestId && (
            <span className="font-mono">
              ID permintaan sesi: {sessionRequestId}
            </span>
          )}
        </CardFooter>
      </Card>
    </section>
  )
}
