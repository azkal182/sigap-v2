import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  BadgeCheck,
  KeyRound,
  Lock,
  LogOut,
  ShieldCheck,
  UserCheck,
} from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { ConfirmDialog } from '@/components/shared'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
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
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false)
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

  const handleConfirmLogout = async () => {
    setLocalLogoutError(null)
    const feedback = await onLogout()
    setShowLogoutConfirm(false)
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
    <section aria-label="Sesi pengguna aktif" className="space-y-4">
      <ConfirmDialog
        open={showLogoutConfirm}
        onOpenChange={(open) => {
          if (!isSubmittingLogout) setShowLogoutConfirm(open)
        }}
        title="Keluar dari Sesi?"
        description="Anda akan keluar dari akun operasional ini dan perlu masuk kembali untuk mengakses SIGAP."
        confirmLabel="Ya, Keluar"
        variant="destructive"
        isPending={isSubmittingLogout}
        onConfirm={handleConfirmLogout}
      />

      <Card className="shadow-xs">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3.5">
              <div
                aria-hidden="true"
                className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-sm font-semibold text-primary-foreground shadow-xs"
              >
                {initials}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-base font-semibold">
                    Sesi Akun Aktif
                  </CardTitle>
                  <Badge
                    variant="secondary"
                    className="gap-1 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  >
                    <BadgeCheck aria-hidden="true" size={12} />
                    Aktif
                  </Badge>
                </div>
                <CardDescription className="mt-0.5 text-xs">
                  Kelola kata sandi dan keamanan sesi akun operasional Anda.
                </CardDescription>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant={showPasswordForm ? 'secondary' : 'outline'}
                size="sm"
                onClick={() => {
                  setShowPasswordForm((prev) => !prev)
                  setPasswordError(null)
                  setPasswordRequestId(null)
                }}
                disabled={isSubmittingLogout || isSubmittingPassword}
              >
                <KeyRound aria-hidden="true" size={15} />
                {showPasswordForm ? 'Tutup Ubah Password' : 'Ubah Password'}
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                onClick={() => setShowLogoutConfirm(true)}
                disabled={isSubmittingLogout || isSubmittingPassword}
              >
                <LogOut aria-hidden="true" size={15} />
                {isSubmittingLogout ? 'Sedang keluar...' : 'Keluar'}
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          {effectiveLogoutError?.errorMessage && (
            <Alert variant="destructive" role="alert">
              <AlertCircle aria-hidden="true" />
              <AlertTitle>Gagal Mengakhiri Sesi</AlertTitle>
              <AlertDescription className="space-y-1">
                <p>{effectiveLogoutError.errorMessage}</p>
                {effectiveLogoutError.requestId && (
                  <p className="font-mono text-xs opacity-90">
                    ID permintaan: {effectiveLogoutError.requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}

          <div className="grid gap-3 sm:grid-cols-2">
            <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <UserCheck aria-hidden="true" size={13} />
                Identitas Akun
              </p>
              <p className="mt-1 text-sm font-semibold text-foreground">
                {user.name}
              </p>
              <p className="text-xs text-muted-foreground">
                Username:{' '}
                <span className="font-mono text-foreground">
                  {user.username}
                </span>
              </p>
            </div>

            <div className="rounded-lg border border-border/70 bg-muted/20 p-3">
              <p className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <ShieldCheck aria-hidden="true" size={13} />
                Peran Akses
              </p>
              <p className="mt-1 text-sm font-semibold text-foreground">
                {user.role ? user.role.name : 'Tidak ditetapkan'}
              </p>
              <p className="text-xs text-muted-foreground">
                Hak akses dan cakupan asrama ditetapkan oleh administrator.
              </p>
            </div>
          </div>

          {showPasswordForm && (
            <>
              <Separator />
              <form
                onSubmit={handleSubmit(onPasswordSubmit)}
                aria-label="Form ubah password"
                className="space-y-4 rounded-xl border border-border/80 bg-muted/20 p-4 sm:p-5"
                noValidate
              >
                <div className="flex items-start gap-2.5">
                  <div className="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                    <Lock aria-hidden="true" size={15} />
                  </div>
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      Ubah Password Akun
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Setelah password diperbarui, Anda akan diminta masuk
                      kembali dengan password baru.
                    </p>
                  </div>
                </div>

                {passwordError && (
                  <Alert variant="destructive" role="alert">
                    <AlertCircle aria-hidden="true" />
                    <AlertTitle>Gagal memperbarui password</AlertTitle>
                    <AlertDescription className="space-y-1">
                      <p>{passwordError}</p>
                      {passwordRequestId && (
                        <p className="font-mono text-xs opacity-90">
                          ID permintaan: {passwordRequestId}
                        </p>
                      )}
                    </AlertDescription>
                  </Alert>
                )}

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="current-password">Password saat ini</Label>
                    <Input
                      id="current-password"
                      type="password"
                      autoComplete="current-password"
                      aria-invalid={errors.currentPassword ? 'true' : undefined}
                      disabled={isSubmittingPassword}
                      placeholder="Masukkan password lama"
                      {...register('currentPassword')}
                    />
                    {errors.currentPassword && (
                      <p role="alert" className="text-xs text-destructive">
                        {errors.currentPassword.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="new-password">Password baru</Label>
                    <Input
                      id="new-password"
                      type="password"
                      autoComplete="new-password"
                      aria-invalid={errors.newPassword ? 'true' : undefined}
                      disabled={isSubmittingPassword}
                      placeholder="Minimal 8 karakter"
                      {...register('newPassword')}
                    />
                    {errors.newPassword && (
                      <p role="alert" className="text-xs text-destructive">
                        {errors.newPassword.message}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      reset()
                      setPasswordError(null)
                      setPasswordRequestId(null)
                      setShowPasswordForm(false)
                    }}
                    disabled={isSubmittingPassword}
                  >
                    Batal
                  </Button>
                  <Button
                    type="submit"
                    size="sm"
                    disabled={isSubmittingPassword}
                  >
                    {isSubmittingPassword
                      ? 'Menyimpan...'
                      : 'Simpan Password Baru'}
                  </Button>
                </div>
              </form>
            </>
          )}
        </CardContent>
      </Card>
    </section>
  )
}
