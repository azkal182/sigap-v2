import {
  AlertCircle,
  Eye,
  Loader2,
  Plus,
  RefreshCw,
  Shield,
  ShieldAlert,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Link } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { AdminRoleSummary } from '../api/access'
import type { CatalogStatus } from '../hooks/use-admin-catalog'
import {
  AccessFeedbackAlert,
  type MutationFeedback,
} from './AccessFeedbackAlert'

export interface RoleListPanelProps {
  status: CatalogStatus
  roles: AdminRoleSummary[]
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  currentUserRoleId: string | null
  canCreateRole: boolean
  banner: MutationFeedback | null
  onRetry: () => Promise<void>
}

export function RoleListPanel({
  status,
  roles,
  requestId,
  errorCode,
  errorMessage,
  currentUserRoleId,
  canCreateRole,
  banner,
  onRetry,
}: RoleListPanelProps) {
  const [search, setSearch] = useState('')

  const filteredRoles = useMemo(() => {
    const keyword = search.trim().toLowerCase()
    if (!keyword) {
      return roles
    }
    return roles.filter((role) => role.name.toLowerCase().includes(keyword))
  }, [roles, search])

  if (status === 'forbidden') {
    return (
      <section aria-label="Daftar role operasional">
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <ShieldAlert aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Akses Manajemen Role Ditolak</CardTitle>
                  <Badge variant="destructive">
                    {errorCode ?? 'FORBIDDEN'}
                  </Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Akun Anda tidak memiliki izin administrasi untuk melihat
                  daftar role operasional.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>Otorisasi Server Menolak Permintaan</AlertTitle>
              <AlertDescription>
                <p>{errorMessage ?? 'Permintaan ditolak.'}</p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      </section>
    )
  }

  return (
    <section aria-label="Daftar role operasional" className="space-y-5">
      <AccessFeedbackAlert feedback={banner} />

      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Shield aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg font-semibold">
                    Daftar Role dalam Kewenangan
                  </CardTitle>
                  {status === 'ready' && (
                    <Badge variant="secondary">{roles.length} Role</Badge>
                  )}
                </div>
                <CardDescription className="mt-0.5">
                  Hanya menampilkan role yang seluruh permission-nya berada di
                  bawah kewenangan Anda. Cakupan asrama diatur langsung pada
                  akun.
                </CardDescription>
              </div>
            </div>

            <CardAction className="flex flex-wrap items-center gap-2">
              {status === 'error' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void onRetry()}
                >
                  <RefreshCw aria-hidden="true" size={14} />
                  Muat ulang
                </Button>
              )}
              {canCreateRole && (
                <Link
                  to="/admin/roles/new"
                  className={buttonVariants({ size: 'sm' })}
                >
                  <Plus aria-hidden="true" size={15} />
                  Buat Role
                </Link>
              )}
            </CardAction>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-3">
          <div className="space-y-1.5 sm:max-w-md">
            <Label htmlFor="admin-role-search">Saring Nama Role</Label>
            <Input
              id="admin-role-search"
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Ketik nama role…"
              disabled={status === 'loading'}
            />
          </div>

          {status === 'error' && (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
                <span>Gagal Memuat Daftar Role</span>
                {errorCode && (
                  <span className="rounded bg-destructive/15 px-1.5 py-0.5 font-mono text-[11px]">
                    {errorCode}
                  </span>
                )}
              </AlertTitle>
              <AlertDescription>
                <p>{errorMessage ?? 'Layanan belum tersedia.'}</p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}

          {status === 'loading' && (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-border py-12 text-center"
            >
              <Loader2
                aria-hidden="true"
                className="animate-spin text-primary"
                size={24}
              />
              <p className="text-sm font-medium">Memuat daftar role…</p>
            </div>
          )}

          {status === 'ready' && filteredRoles.length === 0 && (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/20 px-4 py-12 text-center"
            >
              <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Shield aria-hidden="true" size={20} />
              </div>
              <h3 className="text-sm font-semibold">
                Tidak ada role yang ditemukan
              </h3>
              <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
                {search.trim().length > 0
                  ? 'Tidak ada role yang cocok dengan kata kunci pencarian Anda.'
                  : 'Belum ada role dalam kewenangan Anda yang dapat dikelola.'}
              </p>
            </div>
          )}

          {status === 'ready' && filteredRoles.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-border">
              <Table>
                <TableHeader className="bg-muted/45">
                  <TableRow>
                    <TableHead>Nama Role</TableHead>
                    <TableHead>ID Internal</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {filteredRoles.map((role) => {
                    const isOwnRole = currentUserRoleId === role.id
                    return (
                      <TableRow key={role.id}>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-foreground">
                              {role.name}
                            </span>
                            {isOwnRole && (
                              <Badge
                                variant="outline"
                                className="h-5 px-1.5 text-[10px]"
                              >
                                Role Anda
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {role.id}
                        </TableCell>
                        <TableCell className="text-right">
                          <Link
                            to={`/admin/roles/${role.id}`}
                            className={buttonVariants({
                              size: 'xs',
                              variant: 'outline',
                            })}
                          >
                            <Eye aria-hidden="true" size={13} />
                            Detail & Ubah
                          </Link>
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>

        {status === 'ready' && requestId && (
          <CardFooter className="text-xs text-muted-foreground">
            <span className="font-mono text-[11px]">
              ID permintaan: {requestId}
            </span>
          </CardFooter>
        )}
      </Card>
    </section>
  )
}
