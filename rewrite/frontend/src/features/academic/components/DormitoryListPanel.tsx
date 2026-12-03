import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  Building2,
  ChevronLeft,
  ChevronRight,
  FolderTree,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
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
import { StudentGroupBadge } from '@/features/students'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  createDormitory,
  type AcademicGroupScope,
  type DormitoryItem,
} from '../api/academic'
import type { DormitoriesListStatus } from '../hooks/use-dormitories-list'
import {
  ACADEMIC_GROUP_LABELS,
  academicSearchFormSchema,
  createDormitoryFormSchema,
  type CreateDormitoryFormValues,
  type SearchFilterFormValues,
} from '../schemas/academic-schemas'
import {
  AcademicFeedbackAlert,
  type AcademicMutationFeedback,
} from './AcademicFeedbackAlert'

export interface DormitoryListPanelProps {
  status: DormitoriesListStatus
  dormitories: DormitoryItem[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  page: number
  search: string
  canCreateDormitory: boolean
  availableCreateGroups: AcademicGroupScope[]
  onPageChange: (page: number) => void
  onApplySearch: (search: string) => void
  onResetSearch: () => void
  onRetry: () => Promise<void>
  onCreated: (feedback: AcademicMutationFeedback) => Promise<void>
  onUnauthenticated: () => void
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
  canCreateDormitory,
  availableCreateGroups,
  onPageChange,
  onApplySearch,
  onResetSearch,
  onRetry,
  onCreated,
  onUnauthenticated,
}: DormitoryListPanelProps) {
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [feedback, setFeedback] = useState<AcademicMutationFeedback | null>(
    null,
  )

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const searchForm = useForm<SearchFilterFormValues>({
    resolver: zodResolver(academicSearchFormSchema),
    defaultValues: { search },
  })

  const defaultGroup: AcademicGroupScope =
    availableCreateGroups[0] ?? 'PUTRA'

  const createForm = useForm<CreateDormitoryFormValues>({
    resolver: zodResolver(createDormitoryFormSchema),
    defaultValues: {
      name: '',
      groupScope: defaultGroup,
      level: '1',
    },
  })

  const selectedGroupScope =
    useWatch({ control: createForm.control, name: 'groupScope' }) ??
    defaultGroup

  const handleSubmitSearch = (values: SearchFilterFormValues) => {
    onApplySearch(values.search)
  }

  const handleReset = () => {
    searchForm.reset({ search: '' })
    onResetSearch()
  }

  const handleSubmitCreate = async (values: CreateDormitoryFormValues) => {
    if (isCreating) {
      return
    }
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsCreating(true)
    setFeedback(null)

    try {
      const response = await createDormitory(
        {
          name: values.name.trim(),
          groupScope: values.groupScope,
          level: Number.parseInt(values.level.trim(), 10),
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) {
        return
      }
      createForm.reset({ name: '', groupScope: defaultGroup, level: '1' })
      setShowCreateForm(false)
      const successFeedback: AcademicMutationFeedback = {
        kind: 'success',
        title: 'Asrama Baru Berhasil Dibuat',
        message: `Asrama "${values.name.trim()}" (${ACADEMIC_GROUP_LABELS[values.groupScope]}) tersimpan dan otomatis masuk cakupan akun bermode semua asrama.`,
        requestId: response.meta.requestId || null,
      }
      setFeedback(successFeedback)
      await onCreated(successFeedback)
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) {
        return
      }
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        const message =
          error.status === 403
            ? 'Pembuatan asrama memerlukan izin dormitory:edit, mode semua asrama eksplisit, dan cakupan kelompok tujuan.'
            : error.message
        setFeedback({
          kind: 'error',
          title: 'Gagal Menambahkan Asrama',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Menambahkan Asrama',
          message: 'Terjadi gangguan saat menyimpan asrama baru.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
      }
      if (mountedRef.current) {
        setIsCreating(false)
      }
    }
  }

  const canGoPrev = status === 'ready' && page > 1
  const canGoNext =
    status === 'ready' &&
    pagination.totalPages > 0 &&
    page < pagination.totalPages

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
                  Daftar asrama memerlukan izin{' '}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                    dormitory:view
                  </code>
                  .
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
    <section aria-label="Daftar asrama akademik" className="space-y-5">
      <AcademicFeedbackAlert feedback={feedback} />

      {showCreateForm && canCreateDormitory && (
        <Card className="border-primary/30 shadow-sm">
          <CardHeader className="border-b border-border/70 pb-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle>Tambah Asrama Baru</CardTitle>
                <CardDescription>
                  Memerlukan izin <code className="font-mono">dormitory:edit</code>{' '}
                  dan mode semua asrama. Kelompok Putra/Putri tidak dapat diubah
                  setelah asrama dibuat.
                </CardDescription>
              </div>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Tutup form tambah asrama"
                onClick={() => setShowCreateForm(false)}
                disabled={isCreating}
              >
                <X aria-hidden="true" size={15} />
              </Button>
            </div>
          </CardHeader>
          <form
            onSubmit={(e) =>
              void createForm.handleSubmit(handleSubmitCreate)(e)
            }
            noValidate
          >
            <CardContent className="grid gap-4 pt-4 sm:grid-cols-3">
              <div className="space-y-1.5 sm:col-span-1">
                <Label htmlFor="create-dorm-name">Nama Asrama</Label>
                <Input
                  id="create-dorm-name"
                  type="text"
                  placeholder="Contoh: Asrama Al-Ikhlas"
                  aria-invalid={Boolean(createForm.formState.errors.name)}
                  disabled={isCreating}
                  {...createForm.register('name')}
                />
                {createForm.formState.errors.name?.message && (
                  <p className="text-xs font-medium text-destructive">
                    {createForm.formState.errors.name.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="create-dorm-group">Kelompok</Label>
                <Select
                  value={selectedGroupScope}
                  onValueChange={(value) => {
                    if (value === 'PUTRA' || value === 'PUTRI') {
                      createForm.setValue('groupScope', value, {
                        shouldValidate: true,
                      })
                    }
                  }}
                  disabled={isCreating}
                >
                  <SelectTrigger
                    id="create-dorm-group"
                    className="w-full bg-background"
                  >
                    <SelectValue>
                      {ACADEMIC_GROUP_LABELS[selectedGroupScope]}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {availableCreateGroups.map((group) => (
                      <SelectItem key={group} value={group}>
                        {ACADEMIC_GROUP_LABELS[group]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="create-dorm-level">Level / Urutan</Label>
                <Input
                  id="create-dorm-level"
                  type="number"
                  step="1"
                  aria-invalid={Boolean(createForm.formState.errors.level)}
                  disabled={isCreating}
                  {...createForm.register('level')}
                />
                {createForm.formState.errors.level?.message && (
                  <p className="text-xs font-medium text-destructive">
                    {createForm.formState.errors.level.message}
                  </p>
                )}
              </div>
            </CardContent>
            <CardFooter className="flex justify-end gap-2 border-t border-border/70 pt-4">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setShowCreateForm(false)}
                disabled={isCreating}
              >
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={isCreating}>
                {isCreating ? (
                  <>
                    <Loader2
                      aria-hidden="true"
                      size={14}
                      className="animate-spin"
                    />
                    Menyimpan…
                  </>
                ) : (
                  <>
                    <Plus aria-hidden="true" size={14} />
                    Simpan Asrama
                  </>
                )}
              </Button>
            </CardFooter>
          </form>
        </Card>
      )}

      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Building2 aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg font-semibold">
                    Daftar Asrama dalam Cakupan
                  </CardTitle>
                  {status === 'ready' && (
                    <Badge variant="secondary">
                      {pagination.total} Asrama
                    </Badge>
                  )}
                </div>
                <CardDescription className="mt-0.5">
                  Pilih asrama untuk melihat dan mengelola fan, kelas, mata
                  pelajaran, serta versi SKS.
                </CardDescription>
              </div>
            </div>

            <CardAction className="flex flex-wrap items-center gap-2">
              {canCreateDormitory && !showCreateForm && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setFeedback(null)
                    setShowCreateForm(true)
                  }}
                >
                  <Plus aria-hidden="true" size={14} />
                  Tambah Asrama
                </Button>
              )}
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
            </CardAction>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          <form
            className="flex flex-col gap-3 rounded-xl border border-border/80 bg-muted/30 p-3.5 sm:flex-row sm:items-end"
            onSubmit={(e) =>
              void searchForm.handleSubmit(handleSubmitSearch)(e)
            }
            noValidate
          >
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="dormitory-search">Cari Nama Asrama</Label>
              <Input
                id="dormitory-search"
                type="search"
                placeholder="Ketik nama asrama…"
                className="h-9 bg-background"
                aria-invalid={Boolean(searchForm.formState.errors.search)}
                disabled={status === 'loading'}
                {...searchForm.register('search')}
              />
              {searchForm.formState.errors.search?.message && (
                <p className="text-xs font-medium text-destructive">
                  {searchForm.formState.errors.search.message}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button type="submit" disabled={status === 'loading'}>
                <Search aria-hidden="true" size={14} />
                Cari
              </Button>
              {search.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleReset}
                  disabled={status === 'loading'}
                >
                  <RotateCcw aria-hidden="true" size={14} />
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
              <AlertTitle>{errorCode ?? 'SERVICE_UNAVAILABLE'}</AlertTitle>
              <AlertDescription>
                <p>{errorMessage ?? 'Gagal memuat daftar asrama.'}</p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}

          {status === 'loading' ? (
            <div className="flex flex-col items-center justify-center gap-2.5 py-14 text-center">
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
                Memuat daftar asrama…
              </p>
              <p className="text-xs text-muted-foreground">
                Memuat halaman {page} sesuai cakupan akses Anda.
              </p>
            </div>
          ) : status === 'ready' && dormitories.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-12 text-center">
              <p className="text-sm font-medium text-foreground">
                Tidak ada asrama ditemukan dalam cakupan Anda
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {search.length > 0
                  ? 'Ubah kata kunci pencarian atau reset saringan untuk melihat semua asrama dalam cakupan.'
                  : 'Belum ada asrama terdaftar yang berada dalam cakupan kelompok dan asrama akun Anda.'}
              </p>
              {search.length > 0 && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-3"
                  onClick={handleReset}
                >
                  Tampilkan Semua Asrama
                </Button>
              )}
            </div>
          ) : status === 'ready' ? (
            <div className="overflow-x-auto rounded-xl border border-border/80">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nama Asrama</TableHead>
                    <TableHead>Kelompok</TableHead>
                    <TableHead>Level</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {dormitories.map((dorm) => (
                    <TableRow key={dorm.id}>
                      <TableCell className="font-medium text-foreground">
                        {dorm.name}
                      </TableCell>
                      <TableCell>
                        <StudentGroupBadge group={dorm.groupScope} />
                      </TableCell>
                      <TableCell className="font-mono text-xs text-muted-foreground">
                        {dorm.level ?? '—'}
                      </TableCell>
                      <TableCell className="text-right">
                        <Link
                          to={`/academic/dormitories/${encodeURIComponent(dorm.id)}`}
                          className={buttonVariants({
                            size: 'xs',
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
          ) : null}
        </CardContent>

        <CardFooter className="flex flex-col justify-between gap-3 border-t border-border/70 pt-4 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {status === 'ready' ? (
              <span>
                Halaman {pagination.page} dari{' '}
                {Math.max(1, pagination.totalPages)} ({pagination.total} asrama)
              </span>
            ) : (
              <span>Memuat halaman {page}…</span>
            )}
            {requestId && (
              <span className="font-mono">ID permintaan: {requestId}</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canGoPrev}
              onClick={() => onPageChange(page - 1)}
            >
              <ChevronLeft aria-hidden="true" size={14} />
              Sebelumnya
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canGoNext}
              onClick={() => onPageChange(page + 1)}
            >
              Berikutnya
              <ChevronRight aria-hidden="true" size={14} />
            </Button>
          </div>
        </CardFooter>
      </Card>
    </section>
  )
}
