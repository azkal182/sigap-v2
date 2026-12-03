import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useAuthSession } from '@/features/auth'
import type { MutationFeedback } from '../components/AccessFeedbackAlert'
import { CreateUserForm } from '../components/CreateUserForm'
import { useAdminCatalog } from '../hooks/use-admin-catalog'
import { useMyAccess } from '../hooks/use-my-access'

export function CreateUserPage() {
  const navigate = useNavigate()
  const { refreshSession } = useAuthSession()
  const {
    status: accessStatus,
    allDormitories,
    groupScopes,
    hasPermission,
  } = useMyAccess()
  const [formKey, setFormKey] = useState(0)
  const [createdBanner, setCreatedBanner] = useState<MutationFeedback | null>(
    null,
  )
  const catalog = useAdminCatalog(
    {
      includeRoles: true,
      includePermissions: true,
      includeDormitories: true,
    },
    () => {
      void refreshSession()
    },
  )

  const canViewUsers =
    accessStatus !== 'ready' || hasPermission('user', 'view')

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            ADMINISTRASI AKSES
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Buat Akun Operasional Baru
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Akun baru hanya dapat diberi hak yang termasuk dalam kewenangan Anda
        </p>
      </div>

      {catalog.status === 'loading' && (
        <Card className="shadow-xs">
          <CardContent className="flex flex-col items-center justify-center gap-2.5 py-14 text-center">
            <Loader2
              aria-hidden="true"
              className="animate-spin text-primary"
              size={24}
            />
            <p role="status" aria-live="polite" className="text-sm font-medium">
              Memuat katalog role, permission, dan asrama…
            </p>
          </CardContent>
        </Card>
      )}

      {catalog.status === 'forbidden' && (
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <ShieldAlert aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Akses Pembuatan Akun Ditolak</CardTitle>
                  <Badge variant="destructive">
                    {catalog.errorCode ?? 'FORBIDDEN'}
                  </Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Anda tidak memiliki izin administrasi untuk memuat katalog dan
                  membuat akun operasional.
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Link
                to="/admin/users"
                className={buttonVariants({ size: 'sm', variant: 'outline' })}
              >
                <ArrowLeft aria-hidden="true" size={14} />
                Kembali
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>Akses Ditolak oleh Server</AlertTitle>
              <AlertDescription>
                <p>{catalog.errorMessage ?? 'Permintaan ditolak.'}</p>
                {catalog.requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {catalog.requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      )}

      {catalog.status === 'error' && (
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <CardTitle>Gagal Memuat Katalog Pembuatan Akun</CardTitle>
            <CardAction>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void catalog.retry()}
              >
                <RefreshCw aria-hidden="true" size={14} />
                Coba lagi
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>{catalog.errorCode ?? 'SERVICE_UNAVAILABLE'}</AlertTitle>
              <AlertDescription>
                <p>{catalog.errorMessage ?? 'Layanan belum tersedia.'}</p>
                {catalog.requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {catalog.requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      )}

      {catalog.status === 'ready' && (
        <CreateUserForm
          key={formKey}
          roles={catalog.roles}
          permissions={catalog.permissions}
          dormitories={catalog.dormitories}
          actorGroupScopes={groupScopes}
          actorAllDormitories={allDormitories}
          canViewUsers={canViewUsers}
          initialFeedback={createdBanner}
          onCreated={(userId, requestId) => {
            if (canViewUsers) {
              void navigate(`/admin/users/${userId}`, {
                replace: true,
                state: {
                  banner: {
                    kind: 'success',
                    title: 'Akun Baru Berhasil Dibuat',
                    message:
                      'Akun telah tersimpan. Periksa status aktivasi dan hak efektifnya di bawah ini.',
                    requestId,
                  },
                },
              })
              return
            }
            setCreatedBanner({
              kind: 'success',
              title: 'Akun Baru Berhasil Dibuat',
              message: `Akun baru tersimpan (ID: ${userId}) dengan status sesuai pilihan Anda.`,
              requestId,
            })
            setFormKey((prev) => prev + 1)
          }}
          onUnauthenticated={() => {
            void refreshSession()
          }}
        />
      )}
    </div>
  )
}
