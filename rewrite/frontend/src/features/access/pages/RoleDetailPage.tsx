import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  RefreshCw,
  ShieldAlert,
  ShieldOff,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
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
import { useRoleDetail } from '../hooks/use-role-detail'

interface RouteLocationState {
  banner?: MutationFeedback
}

export function RoleDetailPage() {
  const { id = '' } = useParams<{ id: string }>()
  const navigate = useNavigate()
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
  const { status: accessStatus, hasPermission } = useMyAccess()
  const detail = useRoleDetail(id, () => {
    void refreshSession()
  })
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

  const canEditRole =
    accessStatus !== 'ready' || hasPermission('role', 'edit')
  const canDeleteRole =
    accessStatus !== 'ready' || hasPermission('role', 'delete')

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            ADMINISTRASI AKSES
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Detail & Konfigurasi Role
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Perubahan role mencabut seluruh sesi akun yang memakai role tersebut
        </p>
      </div>

      {(detail.status === 'loading' ||
        (detail.status === 'ready' && catalog.status === 'loading')) && (
        <section aria-label="Formulir administrasi role">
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
                Memuat detail role…
              </p>
            </CardContent>
          </Card>
        </section>
      )}

      {detail.status === 'forbidden' && (
        <section aria-label="Formulir administrasi role">
          <Card className="border-destructive/30 shadow-xs">
            <CardHeader>
              <div className="flex items-start gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                  <ShieldAlert aria-hidden="true" size={20} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>Akses Detail Role Ditolak</CardTitle>
                    <Badge variant="destructive">
                      {detail.errorCode ?? 'FORBIDDEN'}
                    </Badge>
                  </div>
                  <CardDescription className="mt-0.5">
                    Anda tidak memiliki izin untuk melihat detail role ini.
                  </CardDescription>
                </div>
              </div>
              <CardAction>
                <Link
                  to="/admin/roles"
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
        <section aria-label="Formulir administrasi role">
          <Card className="shadow-xs">
            <CardHeader>
              <div className="flex items-start gap-3.5">
                <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                  <ShieldOff aria-hidden="true" size={20} />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <CardTitle>Role Tidak Ditemukan</CardTitle>
                    <Badge variant="outline">
                      {detail.errorCode ?? 'NOT_FOUND'}
                    </Badge>
                  </div>
                  <CardDescription className="mt-0.5">
                    Role tidak ditemukan atau memuat permission/asrama di luar
                    kewenangan Anda.
                  </CardDescription>
                </div>
              </div>
              <CardAction>
                <Link
                  to="/admin/roles"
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
                <AlertTitle>Role Tidak Tersedia dalam Kewenangan Anda</AlertTitle>
                <AlertDescription>
                  <p>{detail.errorMessage ?? 'Data role tidak ditemukan.'}</p>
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
        <section aria-label="Formulir administrasi role">
          <Card className="border-destructive/30 shadow-xs">
            <CardHeader>
              <CardTitle>Gagal Memuat Detail Role</CardTitle>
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
                  to="/admin/roles"
                  className={buttonVariants({ size: 'sm', variant: 'ghost' })}
                >
                  <ArrowLeft aria-hidden="true" size={14} />
                  Daftar Role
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

      {detail.status === 'ready' &&
        detail.roleDetail &&
        (catalog.status === 'error' || catalog.status === 'forbidden') && (
          <section aria-label="Formulir administrasi role">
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
                          ? 'Akses Katalog Role Ditolak'
                          : 'Gagal Memuat Katalog Permission & Asrama'}
                      </CardTitle>
                      <Badge variant="destructive">
                        {catalog.errorCode ??
                          (catalog.status === 'forbidden'
                            ? 'FORBIDDEN'
                            : 'SERVICE_UNAVAILABLE')}
                      </Badge>
                    </div>
                    <CardDescription className="mt-0.5">
                      Formulir perubahan role dinonaktifkan sementara karena
                      daftar permission atau asrama gagal dimuat dari server.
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
                    to="/admin/roles"
                    className={buttonVariants({ size: 'sm', variant: 'ghost' })}
                  >
                    <ArrowLeft aria-hidden="true" size={14} />
                    Daftar Role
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
                        'Gagal memuat katalog permission dan asrama.'}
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
        detail.roleDetail &&
        catalog.status === 'ready' && (
          <RoleFormPanel
          key={`${detail.roleDetail.id}:${detail.requestId ?? 'init'}`}
          mode="edit"
          roleDetail={detail.roleDetail}
          detailRequestId={detail.requestId}
          currentUserRoleId={user?.role?.id ?? null}
          permissions={catalog.permissions}
          dormitories={catalog.dormitories}
          canSubmit={canEditRole}
          canDelete={canDeleteRole}
          banner={banner}
          onBannerChange={setBanner}
          onSaved={async (_roleId, requestId) => {
            setBanner({
              kind: 'success',
              title: 'Perubahan Role Tersimpan',
              message:
                'Konfigurasi role telah diperbarui dan sesi akun terdampak dicabut.',
              requestId,
            })
            await detail.reload()
          }}
          onDeleted={(requestId) => {
            void navigate('/admin/roles', {
              replace: true,
              state: {
                banner: {
                  kind: 'success',
                  title: 'Role Dihapus',
                  message: 'Role operasional berhasil dihapus dari sistem.',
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
