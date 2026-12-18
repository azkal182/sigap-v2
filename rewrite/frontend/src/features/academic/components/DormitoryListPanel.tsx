import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  ArrowRight,
  Building2,
  CheckCircle2,
  FolderTree,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { PaginationBar } from '@/components/shared'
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { StudentGroupBadge } from '@/features/students'
import type { ApiPaginationMeta } from '@/lib/api-client'
import type {
  AcademicGroupScope,
  DormitoryListItem,
} from '../api/academic'
import type {
  DormitoriesListStatus,
  DormitoryGroupFilter,
} from '../hooks/use-dormitories-list'
import {
  ACADEMIC_GROUP_LABELS,
  academicSearchFormSchema,
  type SearchFilterFormValues,
} from '../schemas/academic-schemas'
import {
  CreateDormitoryDialog,
  type CreatedDormitoryInfo,
} from './CreateDormitoryDialog'

export interface DormitoryListPanelProps {
  status: DormitoriesListStatus
  dormitories: DormitoryListItem[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  page: number
  search: string
  groupScope: DormitoryGroupFilter
  canCreateDormitory: boolean
  availableCreateGroups: AcademicGroupScope[]
  availableFilterGroups: AcademicGroupScope[]
  onPageChange: (page: number) => void
  onApplySearch: (search: string) => void
  onGroupScopeChange: (groupScope: DormitoryGroupFilter) => void
  onResetFilters: () => void
  onRetry: () => Promise<void>
  onCreated: () => Promise<void>
  onUnauthenticated: () => void
}

function formatGroupFilterLabel(filter: DormitoryGroupFilter): string {
  return filter === 'ALL' ? 'Semua Kelompok' : ACADEMIC_GROUP_LABELS[filter]
}

export function DormitoryListPanel({
  status,
  dormitories,
  pagination,
  requestId,
  errorCode,
  errorMessage,
  page,
  search,
  groupScope,
  canCreateDormitory,
  availableCreateGroups,
  availableFilterGroups,
  onPageChange,
  onApplySearch,
  onGroupScopeChange,
  onResetFilters,
  onRetry,
  onCreated,
  onUnauthenticated,
}: DormitoryListPanelProps) {
  const [showCreateDialog, setShowCreateDialog] = useState(false)
  const [lastCreated, setLastCreated] = useState<CreatedDormitoryInfo | null>(
    null,
  )

  const searchForm = useForm<SearchFilterFormValues>({
    resolver: zodResolver(academicSearchFormSchema),
    defaultValues: { search },
  })

  useEffect(() => {
    searchForm.reset({ search })
  }, [search, searchForm])

  const hasActiveFilter = search.length > 0 || groupScope !== 'ALL'
  const showGroupFilter = availableFilterGroups.length > 1

  const handleSubmitSearch = (values: SearchFilterFormValues) => {
    onApplySearch(values.search)
  }

  const handleReset = () => {
    searchForm.reset({ search: '' })
    onResetFilters()
  }

  const handleCreated = async (created: CreatedDormitoryInfo) => {
    setLastCreated(created)
    toast.success(`Asrama "${created.name}" berhasil ditambahkan.`)
    await onCreated()
  }

  if (status === 'forbidden') {
    return (
      <section aria-label="Daftar asrama akademik">
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <ShieldAlert aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Akses Struktur Asrama Ditolak</CardTitle>
                  <Badge variant="destructive">
                    {errorCode ?? 'FORBIDDEN'}
                  </Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Anda belum memiliki akses untuk melihat daftar asrama
                  akademik.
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
              <AlertTitle>Akses Ditolak</AlertTitle>
              <AlertDescription>
                <p>
                  {errorMessage ?? 'Anda tidak memiliki hak untuk halaman ini.'}
                </p>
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
    <section aria-label="Daftar asrama akademik" className="space-y-4">
      {lastCreated && (
        <Alert className="border-emerald-500/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100">
          <CheckCircle2 aria-hidden="true" className="text-emerald-600" />
          <AlertTitle>{lastCreated.feedback.title}</AlertTitle>
          <AlertDescription className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <p>{lastCreated.feedback.message}</p>
            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Link
                to={`/academic/dormitories/${encodeURIComponent(lastCreated.id)}`}
                className={buttonVariants({ size: 'sm', variant: 'outline' })}
              >
                Buka Struktur Asrama Ini
                <ArrowRight aria-hidden="true" size={14} />
              </Link>
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => setLastCreated(null)}
              >
                Tutup
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}

      {canCreateDormitory && (
        <CreateDormitoryDialog
          open={showCreateDialog}
          availableGroups={availableCreateGroups}
          onOpenChange={setShowCreateDialog}
          onCreated={handleCreated}
          onUnauthenticated={onUnauthenticated}
        />
      )}

      <Card className="shadow-xs">
        <CardHeader className="border-b border-border/70">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <CardTitle>Daftar Asrama</CardTitle>
              {status === 'ready' && (
                <Badge variant="secondary">{pagination.total} asrama</Badge>
              )}
              {groupScope !== 'ALL' && (
                <Badge variant="outline">
                  Kelompok: {ACADEMIC_GROUP_LABELS[groupScope]}
                </Badge>
              )}
            </div>
            <CardDescription className="mt-1">
              Diurutkan menurut level jenjang, lalu nama asrama. Pilih kelola
              struktur untuk mengatur fan, kelas aktif, mata pelajaran, dan SKS.
            </CardDescription>
          </div>

          <CardAction className="flex flex-wrap items-center gap-2">
            {canCreateDormitory && (
              <Button
                type="button"
                size="sm"
                onClick={() => setShowCreateDialog(true)}
              >
                <Plus aria-hidden="true" size={15} />
                Tambah Asrama
              </Button>
            )}
          </CardAction>
        </CardHeader>

        <CardContent className="space-y-4">
          <form
            onSubmit={searchForm.handleSubmit(handleSubmitSearch)}
            className="space-y-1.5"
            noValidate
          >
            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-end">
              <div className="flex flex-1 flex-col gap-1.5">
                <Label htmlFor="dormitory-search">Cari Asrama</Label>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
                    size={15}
                  />
                  <Input
                    id="dormitory-search"
                    placeholder="Cari nama asrama…"
                    className="pl-8"
                    disabled={status === 'loading'}
                    aria-invalid={Boolean(searchForm.formState.errors.search)}
                    aria-describedby={
                      searchForm.formState.errors.search
                        ? 'dormitory-search-error'
                        : undefined
                    }
                    {...searchForm.register('search')}
                  />
                </div>
              </div>

              {showGroupFilter && (
                <div className="flex w-full flex-col gap-1.5 sm:w-44">
                  <Label htmlFor="dormitory-group-filter">Kelompok</Label>
                  <div>
                    <Select
                      value={groupScope}
                      onValueChange={(value) => {
                        if (
                          value === 'ALL' ||
                          value === 'PUTRA' ||
                          value === 'PUTRI'
                        ) {
                          onGroupScopeChange(value)
                        }
                      }}
                      disabled={status === 'loading'}
                    >
                      <SelectTrigger
                        id="dormitory-group-filter"
                        className="w-full"
                      >
                        <SelectValue>
                          {formatGroupFilterLabel(groupScope)}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="ALL">Semua Kelompok</SelectItem>
                        {availableFilterGroups.map((group) => (
                          <SelectItem key={group} value={group}>
                            {ACADEMIC_GROUP_LABELS[group]}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button type="submit" disabled={status === 'loading'}>
                  Cari
                </Button>
                {hasActiveFilter && (
                  <Button
                    type="button"
                    variant="outline"
                    disabled={status === 'loading'}
                    onClick={handleReset}
                  >
                    <RotateCcw aria-hidden="true" size={14} />
                    Reset
                  </Button>
                )}
                <Button
                  type="button"
                  size="icon"
                  variant="outline"
                  disabled={status === 'loading'}
                  onClick={() => void onRetry()}
                  aria-label="Muat ulang daftar asrama"
                >
                  <RefreshCw
                    aria-hidden="true"
                    size={14}
                    className={
                      status === 'loading' ? 'animate-spin' : undefined
                    }
                  />
                </Button>
              </div>
            </div>

            {searchForm.formState.errors.search && (
              <p
                id="dormitory-search-error"
                className="text-xs text-destructive"
              >
                {searchForm.formState.errors.search.message}
              </p>
            )}
          </form>

          {status === 'loading' && (
            <div className="space-y-2.5" aria-busy="true">
              <div className="h-10 w-full animate-pulse rounded-lg bg-muted/60" />
              <div className="h-10 w-full animate-pulse rounded-lg bg-muted/40" />
              <div className="h-10 w-full animate-pulse rounded-lg bg-muted/30" />
            </div>
          )}

          {status === 'error' && (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>
                Gagal Memuat Asrama{errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  {errorMessage ?? 'Terjadi gangguan saat memuat daftar asrama.'}
                </p>
                {requestId && (
                  <p className="font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void onRetry()}
                >
                  <RefreshCw aria-hidden="true" size={14} />
                  Coba Lagi
                </Button>
              </AlertDescription>
            </Alert>
          )}

          {status === 'ready' && dormitories.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border py-12 text-center">
              <Building2
                aria-hidden="true"
                className="mb-2 text-muted-foreground"
                size={24}
              />
              <p className="text-sm font-medium">
                {hasActiveFilter
                  ? 'Tidak ada asrama yang sesuai filter'
                  : 'Belum ada asrama dalam cakupan Anda'}
              </p>
              <p className="mt-1 max-w-md text-xs text-muted-foreground">
                {hasActiveFilter
                  ? 'Coba ubah kata kunci pencarian atau filter kelompok, atau muat ulang seluruh daftar.'
                  : 'Tambahkan asrama baru jika memiliki wewenang pengelola, atau hubungi pengelola akses.'}
              </p>
              {hasActiveFilter && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-3"
                  onClick={handleReset}
                >
                  Reset Filter
                </Button>
              )}
            </div>
          ) : status === 'ready' ? (
            <>
              <div className="space-y-3 md:hidden">
                {dormitories.map((dorm) => (
                  <div
                    key={dorm.id}
                    className="rounded-lg border border-border/80 bg-card p-3.5 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="font-medium text-foreground">
                          {dorm.name}
                        </p>
                        <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
                          <StudentGroupBadge group={dorm.groupScope} />
                          <Badge variant="outline" className="font-mono text-xs">
                            Level {dorm.level ?? '—'}
                          </Badge>
                        </div>
                      </div>
                    </div>

                    <div className="mt-3 grid grid-cols-3 gap-2 rounded-md bg-muted/40 px-2.5 py-2 text-center text-xs">
                      <div>
                        <p className="font-semibold text-foreground tabular-nums">
                          {dorm.trackCount}
                        </p>
                        <p className="text-muted-foreground">Fan</p>
                      </div>
                      <div>
                        <p className="font-semibold text-foreground tabular-nums">
                          {dorm.activeClassCount}
                        </p>
                        <p className="text-muted-foreground">Kelas Aktif</p>
                      </div>
                      <div>
                        <p className="font-semibold text-foreground tabular-nums">
                          {dorm.activeStudentCount}
                        </p>
                        <p className="text-muted-foreground">Santri Aktif</p>
                      </div>
                    </div>

                    <div className="mt-3">
                      <Link
                        to={`/academic/dormitories/${encodeURIComponent(dorm.id)}`}
                        className={buttonVariants({
                          size: 'sm',
                          variant: 'outline',
                          className: 'w-full',
                        })}
                      >
                        <FolderTree aria-hidden="true" size={14} />
                        Kelola Struktur
                      </Link>
                    </div>
                  </div>
                ))}
              </div>

              <div className="hidden overflow-hidden rounded-lg border border-border/70 md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-24">Level</TableHead>
                      <TableHead>Nama Asrama</TableHead>
                      <TableHead>Kelompok</TableHead>
                      <TableHead className="text-right">Fan</TableHead>
                      <TableHead className="text-right">Kelas Aktif</TableHead>
                      <TableHead className="text-right">Santri Aktif</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {dormitories.map((dorm) => (
                      <TableRow key={dorm.id}>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {dorm.level !== null ? `Level ${dorm.level}` : '—'}
                        </TableCell>
                        <TableCell className="font-medium text-foreground">
                          {dorm.name}
                        </TableCell>
                        <TableCell>
                          <StudentGroupBadge group={dorm.groupScope} />
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {dorm.trackCount}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {dorm.activeClassCount}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">
                          {dorm.activeStudentCount}
                        </TableCell>
                        <TableCell className="text-right">
                          <Link
                            to={`/academic/dormitories/${encodeURIComponent(dorm.id)}`}
                            className={buttonVariants({
                              size: 'sm',
                              variant: 'outline',
                            })}
                          >
                            <FolderTree aria-hidden="true" size={13} />
                            Kelola Struktur
                          </Link>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          ) : null}
        </CardContent>

        <CardFooter className="border-t border-border/70 pt-3">
          <PaginationBar
            className="w-full pt-0"
            page={page}
            totalPages={pagination.totalPages}
            total={pagination.total}
            itemLabel="asrama"
            disabled={status !== 'ready'}
            onPageChange={onPageChange}
          />
        </CardFooter>
      </Card>
    </section>
  )
}
