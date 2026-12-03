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
import { RoleFormPanel } from '../components/RoleFormPanel'
import { useAdminCatalog } from '../hooks/use-admin-catalog'
import { useMyAccess } from '../hooks/use-my-access'

export function CreateRolePage() {
  const navigate = useNavigate()
  const { user, refreshSession } = useAuthSession()
  const { status: accessStatus, hasPermission } = useMyAccess()
  const [banner, setBanner] = useState<MutationFeedback | null>(null)
  const catalog = useAdminCatalog(
    {
      includeRoles: false,
      includePermissions: true,
      includeDormitories: true,
    },
    () => {
      void refreshSession()
    },
  )

  const canAddRole = accessStatus !== 'ready' || hasPermission('role', 'add')

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            ADMINISTRASI AKSES
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Buat Role Operasional Baru
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Pilih permission dan asrama yang termasuk dalam kewenangan Anda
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
              Memuat katalog permission dan asrama…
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
                  <CardTitle>Akses Pembuatan Role Ditolak</CardTitle>
                  <Badge variant="destructive">
                    {catalog.errorCode ?? 'FORBIDDEN'}
                  </Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Anda tidak memiliki izin administrasi untuk membuat role baru.
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Link
                to="/admin/roles"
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
              <AlertTitle>Otorisasi Server Menolak Permintaan</AlertTitle>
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
            <CardTitle>Gagal Memuat Katalog Role</CardTitle>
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
        <RoleFormPanel
          mode="create"
          currentUserRoleId={user?.role?.id ?? null}
          permissions={catalog.permissions}
          dormitories={catalog.dormitories}
          canSubmit={canAddRole}
          canDelete={false}
          banner={banner}
          onBannerChange={setBanner}
          onSaved={(roleId, requestId) => {
            void navigate(`/admin/roles/${roleId}`, {
              replace: true,
              state: {
                banner: {
                  kind: 'success',
                  title: 'Role Baru Berhasil Dibuat',
                  message:
                    'Role baru telah tersimpan beserta permission dan cakupan asramanya.',
                  requestId,
                },
              },
            })
          }}
          onUnauthenticated={() => {
            void refreshSession()
          }}
        />
      )}
    </div>
  )
}
