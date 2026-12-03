import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  UserPlus,
  Users,
} from 'lucide-react'
import { useForm } from 'react-hook-form'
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
import type { ApiPaginationMeta } from '@/lib/api-client'
import type { AdminUserSummary } from '../api/access'
import type { UsersQueryStatus } from '../hooks/use-users-list'
import {
  userSearchFormSchema,
  type UserSearchFormValues,
} from '../schemas/access-schemas'

export interface UserListPanelProps {
  status: UsersQueryStatus
  users: AdminUserSummary[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  page: number
  search: string
  canCreateUser: boolean
  currentUserId: string | null
  onPageChange: (page: number) => void
  onApplySearch: (search: string) => void
  onResetSearch: () => void
  onRetry: () => Promise<void>
}

export function UserListPanel({
  status,
  users,
  pagination,
  requestId,
  errorCode,
  errorMessage,
  page,
  search,
  canCreateUser,
  currentUserId,
  onPageChange,
  onApplySearch,
  onResetSearch,
  onRetry,
}: UserListPanelProps) {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<UserSearchFormValues>({
    resolver: zodResolver(userSearchFormSchema),
    defaultValues: { search },
  })

  const onSubmit = (values: UserSearchFormValues) => {
    onApplySearch(values.search)
  }

  const handleReset = () => {
    reset({ search: '' })
    onResetSearch()
  }

  const hasActiveSearch = search.length > 0
  const canGoPrev = page > 1
  const canGoNext =
    pagination.totalPages > 0 && page < pagination.totalPages

  if (status === 'forbidden') {
    return (
      <section aria-label="Daftar akun operasional">
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <ShieldAlert aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Akses Administrasi Akun Ditolak</CardTitle>
                  <Badge variant="destructive">
                    {errorCode ?? 'FORBIDDEN'}
                  </Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Akun Anda tidak memiliki izin{' '}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                    user:view
                  </code>{' '}
                  untuk melihat daftar akun operasional.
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
    <section aria-label="Daftar akun operasional" className="space-y-5">
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Users aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg font-semibold">
                    Daftar Akun Operasional
                  </CardTitle>
                  {status === 'ready' && (
                    <Badge variant="secondary">
                      {pagination.total} Akun
                    </Badge>
                  )}
                </div>
                <CardDescription className="mt-0.5">
                  Hanya menampilkan akun yang permission, kelompok, dan
                  cakupan asramanya berada dalam kewenangan Anda.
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
              {canCreateUser && (
                <Link
                  to="/admin/users/new"
                  className={buttonVariants({ size: 'sm' })}
                >
                  <UserPlus aria-hidden="true" size={15} />
                  Buat Akun
                </Link>
              )}
            </CardAction>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-3">
          <form
            className="grid gap-3 rounded-xl border border-border/80 bg-muted/30 p-3.5 sm:grid-cols-12 sm:items-end"
            onSubmit={(e) => void handleSubmit(onSubmit)(e)}
            noValidate
          >
            <div className="space-y-1.5 sm:col-span-8">
              <Label htmlFor="admin-user-search">
                Cari Akun (Nama atau Username)
              </Label>
              <Input
                id="admin-user-search"
                type="search"
                placeholder="Ketik nama atau username…"
                className="h-9 bg-background"
                aria-invalid={Boolean(errors.search)}
                aria-describedby={
                  errors.search ? 'admin-user-search-error' : undefined
                }
                disabled={status === 'loading'}
                {...register('search')}
              />
              {errors.search?.message && (
                <p
                  id="admin-user-search-error"
                  className="text-xs font-medium text-destructive"
                >
                  {errors.search.message}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:col-span-4">
              <Button
                type="submit"
                className="flex-1"
                disabled={status === 'loading'}
              >
                <Search aria-hidden="true" size={15} />
                Cari
              </Button>
              {hasActiveSearch && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleReset}
                  disabled={status === 'loading'}
                  aria-label="Reset pencarian akun"
                >
                  <RotateCcw aria-hidden="true" size={15} />
                  Reset
                </Button>
              )}
            </div>
          </form>

          {status === 'error' && (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
                <span>Gagal Memuat Daftar Akun</span>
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
              <p className="text-sm font-medium">Memuat daftar akun…</p>
              <p className="text-xs text-muted-foreground">
                Memeriksa kewenangan administrasi dan cakupan akun di server.
              </p>
            </div>
          )}

          {status === 'ready' && users.length === 0 && (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/20 px-4 py-12 text-center"
            >
              <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Users aria-hidden="true" size={20} />
              </div>
              <h3 className="text-sm font-semibold">
                Tidak ada akun yang ditemukan
              </h3>
              <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
                {hasActiveSearch
                  ? 'Tidak ada akun dalam kewenangan Anda yang cocok dengan kata kunci tersebut.'
                  : 'Belum ada akun operasional yang berada dalam kewenangan dan cakupan Anda.'}
              </p>
              {hasActiveSearch && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  onClick={handleReset}
                >
                  <RotateCcw aria-hidden="true" size={14} />
                  Tampilkan Semua Akun
                </Button>
              )}
            </div>
          )}

          {status === 'ready' && users.length > 0 && (
            <div className="overflow-hidden rounded-xl border border-border">
              <Table>
                <TableHeader className="bg-muted/45">
                  <TableRow>
                    <TableHead>Nama & Username</TableHead>
                    <TableHead>Role</TableHead>
                    <TableHead>Status Akun</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {users.map((item) => {
                    const isSelf = currentUserId === item.id
                    return (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium text-foreground">
                              {item.name}
                            </span>
                            {isSelf && (
                              <Badge
                                variant="outline"
                                className="h-5 px-1.5 text-[10px]"
                              >
                                Akun Anda
                              </Badge>
                            )}
                          </div>
                          <div className="font-mono text-xs text-muted-foreground">
                            @{item.username}
                          </div>
                        </TableCell>
                        <TableCell>
                          {item.role ? (
                            <Badge variant="secondary">{item.role.name}</Badge>
                          ) : (
                            <span className="text-xs text-muted-foreground">
                              Tanpa role
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={item.enabled ? 'default' : 'outline'}
                            className={
                              item.enabled
                                ? ''
                                : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-300'
                            }
                          >
                            {item.enabled ? 'Aktif' : 'Nonaktif'}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right">
                          <Link
                            to={`/admin/users/${item.id}`}
                            className={buttonVariants({
                              size: 'xs',
                              variant: 'outline',
                            })}
                          >
                            <Eye aria-hidden="true" size={13} />
                            Kelola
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

        <CardFooter className="flex flex-col items-start justify-between gap-3 sm:flex-row sm:items-center">
          <div className="space-y-0.5 text-xs text-muted-foreground">
            {status === 'loading' ? (
              <p>Memuat halaman {page}…</p>
            ) : status === 'ready' ? (
              <p>
                Halaman{' '}
                <strong className="text-foreground">
                  {pagination.totalPages === 0 ? 0 : pagination.page}
                </strong>{' '}
                dari{' '}
                <strong className="text-foreground">
                  {pagination.totalPages}
                </strong>{' '}
                ({pagination.total} total akun dalam kewenangan)
              </p>
            ) : (
              <p>Metadata halaman tidak tersedia.</p>
            )}
            {status === 'ready' && requestId && (
              <p className="font-mono text-[11px]">
                ID permintaan: {requestId}
              </p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canGoPrev || status === 'loading'}
              onClick={() => onPageChange(page - 1)}
            >
              <ChevronLeft aria-hidden="true" size={15} />
              Sebelumnya
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canGoNext || status === 'loading'}
              onClick={() => onPageChange(page + 1)}
            >
              Berikutnya
              <ChevronRight aria-hidden="true" size={15} />
            </Button>
          </div>
        </CardFooter>
      </Card>
    </section>
  )
}
