import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  RefreshCw,
  ShieldAlert,
  UserX,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useParams } from 'react-router'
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
import { UserDetailPanels } from '../components/UserDetailPanels'
import { useAdminCatalog } from '../hooks/use-admin-catalog'
import { useMyAccess } from '../hooks/use-my-access'
import { useUserDetail } from '../hooks/use-user-detail'

interface RouteLocationState {
  banner?: MutationFeedback
}

const CATALOG_PERMISSIONS = [
  'user:add',
  'user:edit',
  'role:view',
  'role:add',
  'role:edit',
] as const

export function UserDetailPage() {
  const { id = '' } = useParams<{ id: string }>()
  const location = useLocation()
  const locationState = location.state as RouteLocationState | null
  const [prevId, setPrevId] = useState(id)
  const [banner, setBanner] = useState<MutationFeedback | null>(
    () => locationState?.banner ?? null,
  )

  if (prevId !== id) {
    setPrevId(id)
    setBanner(locationState?.banner ?? null)
  }

  const { user, refreshSession } = useAuthSession()
  const {
    status: accessStatus,
    allDormitories,
    groupScopes,
    hasPermission,
    hasAnyPermission,
  } = useMyAccess()
  const canLoadCatalog =
    accessStatus === 'ready'
      ? hasAnyPermission(CATALOG_PERMISSIONS)
      : accessStatus === 'error'

  const detail = useUserDetail(id, () => {
    void refreshSession()
  })
  const catalog = useAdminCatalog(
    {
      enabled: canLoadCatalog,
      includeRoles: true,
      includePermissions: true,
      includeDormitories: true,
    },
    () => {
      void refreshSession()
    },
  )

  const canEditUser =
    accessStatus !== 'ready' || hasPermission('user', 'edit')
  const canDeactivateUser =
    accessStatus !== 'ready' || hasPermission('user', 'delete')
  const catalogFailed =
    canLoadCatalog &&
    (catalog.status === 'error' || catalog.status === 'forbidden')

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            ADMINISTRASI AKSES
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Detail & Pengaturan Akun
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Perubahan username, penonaktifan, reset password, dan perubahan akses
          mencabut sesi akun sasaran
        </p>
      </div>

      {(detail.status === 'loading' ||
        (detail.status === 'ready' &&
          (accessStatus === 'loading' || catalog.status === 'loading'))) && (
        <section aria-label="Detail administrasi akun">
          <Card className="shadow-xs">
            <CardContent className="flex flex-col items-center justify-center gap-2.5 py-14 text-center">
              <Loader2
                aria-hidden="true"
                className="animate-spin text-primary"
                size={24}
              />
              <p
                role="status"
                aria-live="polite"
                className="text-sm font-medium"
              >
                Memuat detail akun…
              </p>
              <p className="text-xs text-muted-foreground">
                Memeriksa kewenangan administrasi dan hak efektif akun sasaran.
              </p>
            </CardContent>
          </Card>
        </section>
      )}

      {detail.status === 'forbidden' && (
        <section aria-label="Detail administrasi akun">
          <Card className="border-destructive/30 shadow-xs">
            <CardHeader>
              <div className="flex items-start gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                  <ShieldAlert aria-hidden="true" size={20} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>Akses Detail Akun Ditolak</CardTitle>
                    <Badge variant="destructive">
                      {detail.errorCode ?? 'FORBIDDEN'}
                    </Badge>
                  </div>
                  <CardDescription className="mt-0.5">
                    Anda tidak memiliki izin untuk melihat detail akun ini.
                  </CardDescription>
                </div>
              </div>
              <CardAction>
                <Link
                  to="/admin/users"
                  className={buttonVariants({ size: 'sm', variant: 'outline' })}
                >
                  <ArrowLeft aria-hidden="true" size={14} />
                  Kembali ke Daftar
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
                  <p>{detail.errorMessage ?? 'Permintaan ditolak.'}</p>
                  {detail.requestId && (
                    <p className="mt-1 font-mono text-xs opacity-90">
                      ID permintaan: {detail.requestId}
                    </p>
                  )}
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
        </section>
      )}

      {detail.status === 'not-found' && (
        <section aria-label="Detail administrasi akun">
          <Card className="shadow-xs">
            <CardHeader>
              <div className="flex items-start gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                  <UserX aria-hidden="true" size={20} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>Akun Tidak Ditemukan</CardTitle>
                    <Badge variant="outline">
                      {detail.errorCode ?? 'NOT_FOUND'}
                    </Badge>
                  </div>
                  <CardDescription className="mt-0.5">
                    Akun tidak ditemukan atau memiliki hak/cakupan di luar
                    kewenangan administrasi Anda.
                  </CardDescription>
                </div>
              </div>
              <CardAction>
                <Link
                  to="/admin/users"
                  className={buttonVariants({ size: 'sm', variant: 'outline' })}
                >
                  <ArrowLeft aria-hidden="true" size={14} />
                  Kembali ke Daftar
                </Link>
              </CardAction>
            </CardHeader>
            <CardContent>
              <Alert className="bg-muted/30">
                <AlertCircle aria-hidden="true" />
                <AlertTitle>Objek Tidak Tersedia dalam Kewenangan Anda</AlertTitle>
                <AlertDescription>
                  <p>
                    {detail.errorMessage ??
                      'Data akun tidak tersedia atau disembunyikan oleh kebijakan cakupan akses.'}
                  </p>
                  {detail.requestId && (
                    <p className="mt-1 font-mono text-xs text-muted-foreground">
                      ID permintaan: {detail.requestId}
                    </p>
                  )}
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
        </section>
      )}

      {detail.status === 'error' && (
        <section aria-label="Detail administrasi akun">
          <Card className="border-destructive/30 shadow-xs">
            <CardHeader>
              <CardTitle>Gagal Memuat Detail Akun</CardTitle>
              <CardAction className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void detail.reload()}
                >
                  <RefreshCw aria-hidden="true" size={14} />
                  Coba lagi
                </Button>
                <Link
                  to="/admin/users"
                  className={buttonVariants({ size: 'sm', variant: 'ghost' })}
                >
                  <ArrowLeft aria-hidden="true" size={14} />
                  Daftar Akun
                </Link>
              </CardAction>
            </CardHeader>
            <CardContent>
              <Alert
                variant="destructive"
                className="border-destructive/30 bg-destructive/5"
              >
                <AlertCircle aria-hidden="true" />
                <AlertTitle>
                  {detail.errorCode ?? 'SERVICE_UNAVAILABLE'}
                </AlertTitle>
                <AlertDescription>
                  <p>{detail.errorMessage ?? 'Layanan belum tersedia.'}</p>
                  {detail.requestId && (
                    <p className="mt-1 font-mono text-xs opacity-90">
                      ID permintaan: {detail.requestId}
                    </p>
                  )}
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
        </section>
      )}

      {detail.status === 'ready' && detail.userDetail && catalogFailed && (
        <section aria-label="Detail administrasi akun">
          <Card className="border-destructive/30 shadow-xs">
            <CardHeader>
              <div className="flex items-start gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                  {catalog.status === 'forbidden' ? (
                    <ShieldAlert aria-hidden="true" size={20} />
                  ) : (
                    <AlertCircle aria-hidden="true" size={20} />
                  )}
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>
                      {catalog.status === 'forbidden'
                        ? 'Akses Katalog Administrasi Akun Ditolak'
                        : 'Gagal Memuat Katalog Role, Permission & Asrama'}
                    </CardTitle>
                    <Badge variant="destructive">
                      {catalog.errorCode ??
                        (catalog.status === 'forbidden'
                          ? 'FORBIDDEN'
                          : 'SERVICE_UNAVAILABLE')}
                    </Badge>
                  </div>
                  <CardDescription className="mt-0.5">
                    Formulir pengelolaan akun tidak ditampilkan karena katalog
                    role, permission, atau asrama gagal dimuat dari server.
                  </CardDescription>
                </div>
              </div>
              <CardAction className="flex items-center gap-2">
                {catalog.status === 'error' && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={() => void catalog.retry()}
                  >
                    <RefreshCw aria-hidden="true" size={14} />
                    Coba lagi
                  </Button>
                )}
                <Link
                  to="/admin/users"
                  className={buttonVariants({ size: 'sm', variant: 'ghost' })}
                >
                  <ArrowLeft aria-hidden="true" size={14} />
                  Daftar Akun
                </Link>
              </CardAction>
            </CardHeader>
            <CardContent>
              <Alert
                variant="destructive"
                className="border-destructive/30 bg-destructive/5"
              >
                <AlertCircle aria-hidden="true" />
                <AlertTitle>
                  {catalog.errorCode ?? 'SERVICE_UNAVAILABLE'}
                </AlertTitle>
                <AlertDescription>
                  <p>
                    {catalog.errorMessage ??
                      'Gagal memuat katalog administrasi akses.'}
                  </p>
                  {catalog.requestId && (
                    <p className="mt-1 font-mono text-xs opacity-90">
                      ID permintaan: {catalog.requestId}
                    </p>
                  )}
                </AlertDescription>
              </Alert>
            </CardContent>
          </Card>
        </section>
      )}

      {detail.status === 'ready' &&
        detail.userDetail &&
        accessStatus !== 'loading' &&
        !catalogFailed &&
        catalog.status !== 'loading' && (
          <UserDetailPanels
          key={`${detail.userDetail.id}:${detail.requestId ?? 'init'}`}
          userDetail={detail.userDetail}
          detailRequestId={detail.requestId}
          currentUserId={user?.id ?? null}
          roles={catalog.roles}
          permissions={catalog.permissions}
          dormitories={catalog.dormitories}
          actorGroupScopes={groupScopes}
          actorAllDormitories={allDormitories}
          canEditUser={canEditUser}
          canDeactivateUser={canDeactivateUser}
          banner={banner}
          onBannerChange={setBanner}
          onReload={detail.reload}
          onUnauthenticated={() => {
            void refreshSession()
          }}
        />
      )}
    </div>
  )
}
