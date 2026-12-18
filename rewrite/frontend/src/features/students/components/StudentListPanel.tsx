import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  AlertTriangle,
  Building2,
  ChevronLeft,
  ChevronRight,
  Eye,
  GraduationCap,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Users,
} from 'lucide-react'
import { useForm, useWatch } from 'react-hook-form'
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
import type { ApiPaginationMeta } from '@/lib/api-client'
import type { Student, StudentStatus } from '../api/students'
import type { StudentsQueryStatus } from '../hooks/use-students-list'
import {
  STUDENT_STATUS_LABELS,
  STUDENT_STATUS_OPTIONS,
  studentFilterFormSchema,
  type StudentFilterFormValues,
} from '../schemas/student-filters'
import {
  StudentGroupBadge,
  StudentStatusBadge,
} from './StudentBadges'

export interface StudentListPanelProps {
  status: StudentsQueryStatus
  students: Student[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  page: number
  search: string
  statusFilter: '' | StudentStatus
  onPageChange: (page: number) => void
  onApplyFilters: (filters: {
    search: string
    status: '' | StudentStatus
  }) => void
  onResetFilters: () => void
  onRetry: () => Promise<void>
}

export function StudentListPanel({
  status,
  students,
  pagination,
  requestId,
  errorCode,
  errorMessage,
  page,
  search,
  statusFilter,
  onPageChange,
  onApplyFilters,
  onResetFilters,
  onRetry,
}: StudentListPanelProps) {
  const {
    register,
    handleSubmit,
    reset,
    control,
    setValue,
    formState: { errors },
  } = useForm<StudentFilterFormValues>({
    resolver: zodResolver(studentFilterFormSchema),
    defaultValues: {
      search,
      status: statusFilter,
    },
  })

  const statusValue = useWatch({ control, name: 'status' }) ?? ''

  const onSubmitFilter = (values: StudentFilterFormValues) => {
    onApplyFilters({
      search: values.search,
      status: values.status,
    })
  }

  const handleReset = () => {
    reset({ search: '', status: '' })
    onResetFilters()
  }

  const hasActiveFilters = search.length > 0 || statusFilter.length > 0
  const canGoPrev = page > 1
  const canGoNext =
    pagination.totalPages > 0 && page < pagination.totalPages

  if (status === 'forbidden') {
    return (
      <section aria-label="Daftar santri akademik">
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <ShieldAlert aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Akses Data Santri Ditolak</CardTitle>
                  <Badge variant="destructive">{errorCode ?? 'FORBIDDEN'}</Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Akun Anda tidak memiliki izin{' '}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                    student:view
                  </code>{' '}
                  untuk mengakses daftar santri akademik.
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
                <p>{errorMessage ?? 'Akses ditolak.'}</p>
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
    <section aria-label="Daftar santri akademik" className="space-y-5">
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
                    Daftar Santri Akademik
                  </CardTitle>
                  {status === 'ready' && (
                    <Badge variant="secondary">
                      {pagination.total} Santri
                    </Badge>
                  )}
                </div>
                <CardDescription className="mt-0.5">
                  Menampilkan data santri sesuai cakupan kelompok (Putra/Putri)
                  dan asrama yang diberikan kepada akun Anda.
                </CardDescription>
              </div>
            </div>

            {status === 'error' && (
              <CardAction>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void onRetry()}
                >
                  <RefreshCw aria-hidden="true" size={14} />
                  Muat ulang
                </Button>
              </CardAction>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-3">
          {/* Filter Form (React Hook Form + Zod) */}
          <form
            className="grid gap-3 rounded-xl border border-border/80 bg-muted/30 p-3.5 sm:grid-cols-12 sm:items-end"
            onSubmit={(e) => void handleSubmit(onSubmitFilter)(e)}
            noValidate
          >
            <div className="space-y-1.5 sm:col-span-6">
              <Label htmlFor="student-search">
                Cari Santri (Nama, NIS, atau ID Anggota)
              </Label>
              <div className="relative">
                <Input
                  id="student-search"
                  type="search"
                  placeholder="Ketik nama, NIS, atau ID anggota…"
                  className="h-9 bg-background pr-8"
                  aria-invalid={Boolean(errors.search)}
                  aria-describedby={
                    errors.search ? 'student-search-error' : undefined
                  }
                  disabled={status === 'loading'}
                  {...register('search')}
                />
              </div>
              {errors.search?.message && (
                <p
                  id="student-search-error"
                  className="text-xs font-medium text-destructive"
                >
                  {errors.search.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5 sm:col-span-3">
              <Label htmlFor="student-status-filter">Status Akademik</Label>
              <Select
                value={statusValue || '__all__'}
                onValueChange={(value) => {
                  if (value === null) {
                    return
                  }
                  setValue(
                    'status',
                    value === '__all__' ? '' : (value as StudentStatus),
                    { shouldValidate: true },
                  )
                }}
                disabled={status === 'loading'}
              >
                <SelectTrigger
                  id="student-status-filter"
                  className="w-full bg-background data-[size=default]:h-9"
                >
                  <SelectValue>
                    {statusValue
                      ? STUDENT_STATUS_LABELS[statusValue]
                      : 'Semua Status'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">Semua Status</SelectItem>
                  {STUDENT_STATUS_OPTIONS.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {STUDENT_STATUS_LABELS[opt]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-wrap items-center gap-2 sm:col-span-3">
              <Button
                type="submit"
                className="flex-1"
                disabled={status === 'loading'}
              >
                <Search aria-hidden="true" size={15} />
                Terapkan
              </Button>
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleReset}
                  disabled={status === 'loading'}
                  aria-label="Reset filter pencarian"
                >
                  <RotateCcw aria-hidden="true" size={15} />
                  Reset
                </Button>
              )}
            </div>
          </form>

          {/* Error state */}
          {status === 'error' && (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
                <span>Gagal Memuat Daftar Santri</span>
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

          {/* Loading state */}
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
              <p className="text-sm font-medium">Memuat data santri…</p>
              <p className="text-xs text-muted-foreground">
                Memeriksa hak akses dan cakupan asrama Anda di server.
              </p>
            </div>
          )}

          {/* Empty state */}
          {status === 'ready' && students.length === 0 && (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/20 px-4 py-12 text-center"
            >
              <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Users aria-hidden="true" size={20} />
              </div>
              <h3 className="text-sm font-semibold">
                Tidak ada data santri yang ditemukan
              </h3>
              <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
                {hasActiveFilters
                  ? 'Tidak ada santri dalam cakupan Anda yang cocok dengan kata kunci atau filter status yang dipilih.'
                  : 'Belum ada santri yang terdaftar dalam cakupan kelompok (Putra/Putri) dan asrama Anda.'}
              </p>
              {hasActiveFilters && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  onClick={handleReset}
                >
                  <RotateCcw aria-hidden="true" size={14} />
                  Tampilkan Semua dalam Cakupan
                </Button>
              )}
            </div>
          )}

          {/* Data Table */}
          {status === 'ready' && students.length > 0 && (
            <>
              {students.some((student) => !student.externalMemberId) && (
                <Alert className="border-amber-500/50 bg-amber-500/10">
                  <AlertTriangle aria-hidden="true" />
                  <AlertTitle>Ada Santri Tanpa ID Anggota Integrasi</AlertTitle>
                  <AlertDescription>
                    Sebagian santri pada daftar ini belum memiliki ID Anggota
                    integrasi. Buka halaman <strong>Detail</strong> santri
                    untuk mengisi atau memperbaiki ID Anggota secara manual.
                  </AlertDescription>
                </Alert>
              )}
              <div className="overflow-hidden rounded-xl border border-border">
              <Table>
                <TableHeader className="bg-muted/45">
                  <TableRow>
                    <TableHead className="w-[130px]">NIS</TableHead>
                    <TableHead>Nama Santri</TableHead>
                    <TableHead>Kelompok</TableHead>
                    <TableHead>Asrama</TableHead>
                    <TableHead>Kelas & Fan</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {students.map((student) => (
                    <TableRow key={student.id}>
                      <TableCell className="font-mono text-xs font-medium">
                        {student.nis}
                      </TableCell>
                      <TableCell>
                        <div className="font-medium text-foreground">
                          {student.name}
                        </div>
                        {student.externalMemberId ? (
                          <div className="font-mono text-[11px] text-muted-foreground">
                            ID Anggota: {student.externalMemberId}
                          </div>
                        ) : (
                          <div className="mt-0.5">
                            <Badge
                              variant="outline"
                              className="border-amber-500/50 bg-amber-500/10 text-[10px] text-amber-800 dark:text-amber-300"
                            >
                              ID Anggota Kosong
                            </Badge>
                          </div>
                        )}
                      </TableCell>
                      <TableCell>
                        <StudentGroupBadge group={student.groupScope} />
                      </TableCell>
                      <TableCell>
                        {student.dormitory ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                            <Building2
                              aria-hidden="true"
                              size={13}
                              className="text-muted-foreground"
                            />
                            {student.dormitory.name}
                          </span>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            Belum ditempatkan
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        {student.class ? (
                          <div className="text-xs">
                            <div className="inline-flex items-center gap-1 font-medium text-foreground">
                              <GraduationCap
                                aria-hidden="true"
                                size={13}
                                className="text-primary"
                              />
                              <span>{student.class.name}</span>
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              Fan: {student.class.track.name}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">
                            Belum ada kelas
                          </span>
                        )}
                      </TableCell>
                      <TableCell>
                        <StudentStatusBadge status={student.status} />
                      </TableCell>
                      <TableCell className="text-right">
                        <Link
                          to={`/students/${student.id}`}
                          className={buttonVariants({
                            size: 'xs',
                            variant: 'outline',
                          })}
                        >
                          <Eye aria-hidden="true" size={13} />
                          Detail
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            </>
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
                ({pagination.total} total santri dalam cakupan)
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
