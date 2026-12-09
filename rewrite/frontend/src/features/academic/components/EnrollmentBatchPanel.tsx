import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Building2,
  ChevronLeft,
  ChevronRight,
  GraduationCap,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  Trash2,
  Users,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  StudentGroupBadge,
  StudentStatusBadge,
  type Student,
  type StudentPlacementClass,
  type StudentPlacementDormitory,
  type StudentsQueryStatus,
} from '@/features/students'
import type { PlacementOptionsStatus } from '@/features/students/hooks/use-student-placement-options'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  moveStudentsDormitory,
  promoteStudents,
  transferStudents,
} from '../api/academic'
import {
  academicSearchFormSchema,
  createEnrollmentTargetSchema,
  ENROLLMENT_MODE_DESCRIPTIONS,
  ENROLLMENT_MODE_LABELS,
  getTodayJakartaDate,
  type EnrollmentBatchMode,
  type EnrollmentTargetFormValues,
  type SearchFilterFormValues,
} from '../schemas/academic-schemas'
import {
  AcademicFeedbackAlert,
  type AcademicMutationFeedback,
} from './AcademicFeedbackAlert'

const MAX_BATCH_STUDENTS = 100

export interface EnrollmentBatchPanelProps {
  studentsStatus: StudentsQueryStatus
  students: Student[]
  pagination: ApiPaginationMeta
  studentsRequestId: string | null
  studentsErrorCode: string | null
  studentsErrorMessage: string | null
  page: number
  search: string
  dormitoryFilterId: string
  optionsStatus: PlacementOptionsStatus
  dormitories: StudentPlacementDormitory[]
  classes: StudentPlacementClass[]
  optionsErrorCode: string | null
  optionsErrorMessage: string | null
  optionsRequestId: string | null
  onPageChange: (page: number) => void
  onApplyStudentFilter: (search: string, dormitoryId: string) => void
  onResetStudentFilter: () => void
  onRetryStudents: () => Promise<void>
  onRetryOptions: () => Promise<void>
  onBatchSuccess: () => Promise<void>
  onUnauthenticated: () => void
}

export function EnrollmentBatchPanel({
  studentsStatus,
  students,
  pagination,
  studentsRequestId,
  studentsErrorCode,
  studentsErrorMessage,
  page,
  search,
  dormitoryFilterId,
  optionsStatus,
  dormitories,
  classes,
  optionsErrorCode,
  optionsErrorMessage,
  optionsRequestId,
  onPageChange,
  onApplyStudentFilter,
  onResetStudentFilter,
  onRetryStudents,
  onRetryOptions,
  onBatchSuccess,
  onUnauthenticated,
}: EnrollmentBatchPanelProps) {
  const [mode, setMode] = useState<EnrollmentBatchMode>('transfer')
  const [selectedMap, setSelectedMap] = useState<Record<string, Student>>({})
  const [confirmPayload, setConfirmPayload] =
    useState<EnrollmentTargetFormValues | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<AcademicMutationFeedback | null>(
    null,
  )
  const [filterDormId, setFilterDormId] = useState(dormitoryFilterId)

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

  const targetSchema = useMemo(() => createEnrollmentTargetSchema(mode), [mode])

  const targetForm = useForm<EnrollmentTargetFormValues>({
    resolver: zodResolver(targetSchema),
    defaultValues: {
      date: getTodayJakartaDate(),
      targetDormitoryId: '',
      targetClassId: '',
    },
  })

  const selectedTargetDormId =
    useWatch({ control: targetForm.control, name: 'targetDormitoryId' }) ?? ''
  const selectedTargetClassId =
    useWatch({ control: targetForm.control, name: 'targetClassId' }) ?? ''

  const selectedStudents = useMemo(
    () => Object.values(selectedMap),
    [selectedMap],
  )
  const selectedCount = selectedStudents.length

  const classesForTargetDorm = useMemo(() => {
    if (!selectedTargetDormId) return []
    return classes.filter((cls) => cls.dormitoryId === selectedTargetDormId)
  }, [classes, selectedTargetDormId])

  const selectedTargetDorm = useMemo(
    () => dormitories.find((d) => d.id === selectedTargetDormId) ?? null,
    [dormitories, selectedTargetDormId],
  )

  const selectedTargetClass = useMemo(
    () =>
      classesForTargetDorm.find((c) => c.id === selectedTargetClassId) ?? null,
    [classesForTargetDorm, selectedTargetClassId],
  )

  const filterDormName = useMemo(
    () => dormitories.find((d) => d.id === filterDormId)?.name ?? null,
    [dormitories, filterDormId],
  )

  const toggleStudent = (student: Student) => {
    setConfirmPayload(null)
    setSelectedMap((prev) => {
      if (prev[student.id]) {
        const next = { ...prev }
        delete next[student.id]
        return next
      }
      if (Object.keys(prev).length >= MAX_BATCH_STUDENTS) {
        setFeedback({
          kind: 'warning',
          title: 'Batas Maksimal Batch Tercapai',
          message: `Setiap permintaan perpindahan/kenaikan dibatasi maksimal ${MAX_BATCH_STUDENTS} santri.`,
        })
        return prev
      }
      return { ...prev, [student.id]: student }
    })
  }

  const selectCurrentPage = () => {
    setConfirmPayload(null)
    setSelectedMap((prev) => {
      const next = { ...prev }
      let reachedLimit = false
      for (const student of students) {
        if (next[student.id]) continue
        if (Object.keys(next).length >= MAX_BATCH_STUDENTS) {
          reachedLimit = true
          break
        }
        next[student.id] = student
      }
      if (reachedLimit) {
        setFeedback({
          kind: 'warning',
          title: 'Batas Maksimal Batch Tercapai',
          message: `Hanya ${MAX_BATCH_STUDENTS} santri pertama yang dipilih karena batas per permintaan adalah ${MAX_BATCH_STUDENTS} santri.`,
        })
      }
      return next
    })
  }

  const clearSelection = () => {
    setSelectedMap({})
    setConfirmPayload(null)
  }

  const handleModeChange = (nextMode: EnrollmentBatchMode) => {
    setMode(nextMode)
    setConfirmPayload(null)
    setFeedback(null)
    if (nextMode === 'move-dormitory') {
      targetForm.setValue('targetClassId', '', { shouldValidate: false })
      targetForm.clearErrors('targetClassId')
    }
  }

  const handleFilterSubmit = (values: SearchFilterFormValues) => {
    onApplyStudentFilter(values.search, filterDormId)
  }

  const handleFilterReset = () => {
    searchForm.reset({ search: '' })
    setFilterDormId('')
    onResetStudentFilter()
  }

  const handleRequestConfirmation = (values: EnrollmentTargetFormValues) => {
    setFeedback(null)
    if (selectedCount === 0) {
      setFeedback({
        kind: 'warning',
        title: 'Belum Ada Santri Dipilih',
        message:
          'Pilih minimal 1 santri (maksimal 100 santri) dari daftar di atas sebelum melanjutkan.',
      })
      return
    }
    if (selectedCount > MAX_BATCH_STUDENTS) {
      setFeedback({
        kind: 'warning',
        title: 'Melebihi Batas Batch',
        message: `Maksimal ${MAX_BATCH_STUDENTS} santri per permintaan.`,
      })
      return
    }
    setConfirmPayload(values)
  }

  const handleExecuteBatch = async () => {
    if (isSubmitting || !confirmPayload || selectedCount === 0) {
      return
    }
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsSubmitting(true)
    setFeedback(null)

    const studentIds = Object.keys(selectedMap)

    try {
      const response =
        mode === 'transfer'
          ? await transferStudents(
              {
                studentIds,
                targetClassId: confirmPayload.targetClassId,
                date: confirmPayload.date,
              },
              controller.signal,
            )
          : mode === 'promote'
            ? await promoteStudents(
                {
                  studentIds,
                  targetClassId: confirmPayload.targetClassId,
                  date: confirmPayload.date,
                },
                controller.signal,
              )
            : await moveStudentsDormitory(
                {
                  studentIds,
                  targetDormitoryId: confirmPayload.targetDormitoryId,
                  date: confirmPayload.date,
                },
                controller.signal,
              )

      if (!mountedRef.current || controllerRef.current !== controller) {
        return
      }
      setConfirmPayload(null)
      setSelectedMap({})
      setFeedback({
        kind: 'success',
        title: `${ENROLLMENT_MODE_LABELS[mode]} Berhasil`,
        message: `Seluruh ${studentIds.length} santri berhasil diproses secara atomik per tanggal ${confirmPayload.date} (WIB).`,
        requestId: response.meta.requestId || null,
      })
      await onBatchSuccess()
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) return
      setConfirmPayload(null)
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        const isUncertainOutcome =
          error.status === 0 ||
          error.status >= 500 ||
          error.code === 'NETWORK_ERROR' ||
          error.code === 'DEPENDENCY_TIMEOUT' ||
          error.code === 'INVALID_RESPONSE'

        if (isUncertainOutcome) {
          setFeedback({
            kind: 'warning',
            title: 'Status Permintaan Batch Belum Dapat Dipastikan',
            message:
              'Koneksi terputus, permintaan melewati batas waktu, atau respons layanan tidak dapat dipastikan. Server mungkin sudah menyimpan perpindahan ini meskipun respons belum diterima. Periksa daftar dan riwayat santri terlebih dahulu sebelum mencoba mengirim ulang.',
            code: error.code,
            requestId: error.requestId,
          })
          return
        }

        const message =
          error.status === 409
            ? 'Seluruh batch dibatalkan (0 santri berubah): satu atau lebih santri bertabrakan dengan aturan perpindahan/kenaikan atau tanggal riwayat. Periksa status aktif, kelompok, asrama/fan asal, serta tanggal efektif.'
            : error.status === 404
              ? 'Seluruh batch dibatalkan (0 santri berubah): santri, kelas aktif, atau asrama tujuan tidak ditemukan atau berada di luar cakupan Anda.'
              : error.status === 403
                ? 'Seluruh batch dibatalkan (0 santri berubah): Anda tidak memiliki izin student:edit atau cakupan yang diperlukan.'
                : `Seluruh batch dibatalkan (0 santri berubah): ${error.message}`
        setFeedback({
          kind: error.status === 409 ? 'warning' : 'error',
          title: 'Permintaan Batch Dibatalkan Secara Atomik',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'warning',
          title: 'Status Permintaan Batch Belum Dapat Dipastikan',
          message:
            'Terjadi gangguan saat berkomunikasi dengan server sehingga hasil batch belum diketahui. Server mungkin sudah memproses permintaan ini; periksa daftar dan riwayat santri terlebih dahulu sebelum mencoba lagi.',
          code: 'NETWORK_ERROR',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsSubmitting(false)
    }
  }

  const canGoPrev = studentsStatus === 'ready' && page > 1
  const canGoNext =
    studentsStatus === 'ready' &&
    pagination.totalPages > 0 &&
    page < pagination.totalPages

  const needsActiveClass = mode !== 'move-dormitory'
  const noActiveClassesInDorm =
    needsActiveClass &&
    selectedTargetDormId.length > 0 &&
    classesForTargetDorm.length === 0

  if (optionsStatus === 'forbidden' || studentsStatus === 'forbidden') {
    return (
      <section aria-label="Perpindahan dan kenaikan santri">
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <ShieldAlert aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Akses Perpindahan Santri Ditolak</CardTitle>
                  <Badge variant="destructive">FORBIDDEN</Badge>
                </div>
                <CardDescription>
                  Alur ini memerlukan izin{' '}
                  <code className="font-mono">student:view</code> dan{' '}
                  <code className="font-mono">student:edit</code> beserta
                  cakupan asrama yang sesuai.
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Link
                to="/students"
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
              <AlertTitle>Otorisasi Ditolak</AlertTitle>
              <AlertDescription>
                <p>
                  {optionsErrorMessage ??
                    studentsErrorMessage ??
                    'Akses ditolak oleh server.'}
                </p>
                {(optionsRequestId ?? studentsRequestId) && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {optionsRequestId ?? studentsRequestId}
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
    <section aria-label="Perpindahan dan kenaikan santri" className="space-y-6">
      <div className="flex flex-wrap items-center gap-2">
        <Link
          to="/academic/dormitories"
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          <ArrowLeft aria-hidden="true" size={14} />
          Struktur Asrama
        </Link>
        <Link
          to="/students"
          className={buttonVariants({ size: 'sm', variant: 'ghost' })}
        >
          Daftar Santri
        </Link>
      </div>

      <AcademicFeedbackAlert feedback={feedback} />

      {/* Step 1: Select Batch Operation Mode */}
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <ArrowLeftRight aria-hidden="true" size={19} />
            </div>
            <div>
              <CardTitle>Langkah 1 — Pilih Jenis Perpindahan / Kenaikan</CardTitle>
              <CardDescription>
                Maksimal {MAX_BATCH_STUDENTS} santri per permintaan dan bersifat{' '}
                <strong>atomik</strong>: jika satu gagal, seluruh batch
                dibatalkan.
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3 pt-4">
          <Tabs
            value={mode}
            onValueChange={(next) =>
              handleModeChange(next as EnrollmentBatchMode)
            }
          >
            <TabsList
              aria-label="Mode perpindahan santri"
              className="h-auto flex-wrap"
            >
              {(
                [
                  'transfer',
                  'promote',
                  'move-dormitory',
                ] as EnrollmentBatchMode[]
              ).map((opt) => (
                <TabsTrigger key={opt} value={opt} disabled={isSubmitting}>
                  {ENROLLMENT_MODE_LABELS[opt]}
                </TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          <p className="text-xs text-muted-foreground">
            {ENROLLMENT_MODE_DESCRIPTIONS[mode]}
          </p>
        </CardContent>
      </Card>

      {/* Step 2: Select Students */}
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Users aria-hidden="true" size={19} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Langkah 2 — Pilih Santri Aktif</CardTitle>
                  <Badge variant={selectedCount > 0 ? 'default' : 'secondary'}>
                    {selectedCount} / {MAX_BATCH_STUDENTS} dipilih
                  </Badge>
                </div>
                <CardDescription>
                  Saring berdasarkan nama/NIS atau asrama di server, lalu
                  centang santri yang akan diproses bersama.
                </CardDescription>
              </div>
            </div>

            <CardAction className="flex flex-wrap items-center gap-2">
              {studentsStatus === 'ready' && students.length > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={isSubmitting}
                  onClick={selectCurrentPage}
                >
                  Pilih Halaman Ini
                </Button>
              )}
              {selectedCount > 0 && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={isSubmitting}
                  onClick={clearSelection}
                >
                  <Trash2 aria-hidden="true" size={12} />
                  Kosongkan Pilihan
                </Button>
              )}
            </CardAction>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          <Alert className="bg-muted/35">
            <Info aria-hidden="true" />
            <AlertTitle>Batas Filter Daftar Santri</AlertTitle>
            <AlertDescription>
              Pencarian nama/NIS dan filter <strong>Asrama</strong> dijalankan
              di server. Filter <strong>Kelas</strong> secara global belum
              tersedia pada API daftar santri saat ini, sehingga tidak
              ditampilkan agar tidak menyesatkan hasil lintas halaman.
            </AlertDescription>
          </Alert>

          <form
            className="grid gap-3 rounded-xl border border-border/80 bg-muted/30 p-3.5 sm:grid-cols-12 sm:items-end"
            onSubmit={(e) => void searchForm.handleSubmit(handleFilterSubmit)(e)}
            noValidate
          >
            <div className="space-y-1.5 sm:col-span-5">
              <Label htmlFor="enroll-student-search">
                Cari Santri (Nama / NIS / ID Anggota)
              </Label>
              <Input
                id="enroll-student-search"
                type="search"
                placeholder="Ketik nama atau NIS…"
                className="h-9 bg-background"
                disabled={studentsStatus === 'loading'}
                {...searchForm.register('search')}
              />
            </div>

            <div className="space-y-1.5 sm:col-span-4">
              <Label htmlFor="enroll-filter-dorm">Filter Asrama Asal</Label>
              <Select
                value={filterDormId || '__all__'}
                onValueChange={(value) => {
                  if (value === null) return
                  setFilterDormId(value === '__all__' ? '' : value)
                }}
                disabled={
                  studentsStatus === 'loading' || optionsStatus !== 'ready'
                }
              >
                <SelectTrigger
                  id="enroll-filter-dorm"
                  className="w-full bg-background data-[size=default]:h-9"
                >
                  <SelectValue>
                    {filterDormName ?? 'Semua Asrama dalam Cakupan'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">
                    Semua Asrama dalam Cakupan
                  </SelectItem>
                  {dormitories.map((dorm) => (
                    <SelectItem key={dorm.id} value={dorm.id}>
                      {dorm.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2 sm:col-span-3">
              <Button
                type="submit"
                className="flex-1"
                disabled={studentsStatus === 'loading'}
              >
                <Search aria-hidden="true" size={14} />
                Terapkan
              </Button>
              {(search.length > 0 || dormitoryFilterId.length > 0) && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label="Reset filter santri"
                  disabled={studentsStatus === 'loading'}
                  onClick={handleFilterReset}
                >
                  <RotateCcw aria-hidden="true" size={14} />
                </Button>
              )}
            </div>
          </form>

          {studentsStatus === 'error' && (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
                <span>{studentsErrorCode ?? 'SERVICE_UNAVAILABLE'}</span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void onRetryStudents()}
                >
                  <RefreshCw aria-hidden="true" size={12} />
                  Coba lagi
                </Button>
              </AlertTitle>
              <AlertDescription>
                <p>{studentsErrorMessage ?? 'Gagal memuat daftar santri.'}</p>
                {studentsRequestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {studentsRequestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}

          {studentsStatus === 'loading' ? (
            <div className="flex flex-col items-center justify-center gap-2 py-12 text-center">
              <Loader2
                aria-hidden="true"
                className="animate-spin text-primary"
                size={22}
              />
              <p
                role="status"
                aria-live="polite"
                className="text-sm font-medium"
              >
                Memuat daftar santri aktif…
              </p>
            </div>
          ) : studentsStatus === 'ready' && students.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center text-xs text-muted-foreground">
              Tidak ada santri aktif yang cocok dalam cakupan Anda.
            </div>
          ) : studentsStatus === 'ready' ? (
            <div className="overflow-x-auto rounded-xl border border-border/80">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">Pilih</TableHead>
                    <TableHead>Santri</TableHead>
                    <TableHead>Kelompok</TableHead>
                    <TableHead>Asrama Saat Ini</TableHead>
                    <TableHead>Kelas &amp; Fan Saat Ini</TableHead>
                    <TableHead>Status</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {students.map((student) => {
                    const checked = Boolean(selectedMap[student.id])
                    return (
                      <TableRow
                        key={student.id}
                        className={checked ? 'bg-primary/5' : undefined}
                      >
                        <TableCell>
                          <Checkbox
                            aria-label={`Pilih ${student.name}`}
                            checked={checked}
                            disabled={isSubmitting}
                            onCheckedChange={() => toggleStudent(student)}
                          />
                        </TableCell>
                        <TableCell>
                          <p className="font-medium text-foreground">
                            {student.name}
                          </p>
                          <p className="font-mono text-[11px] text-muted-foreground">
                            NIS: {student.nis}
                          </p>
                        </TableCell>
                        <TableCell>
                          <StudentGroupBadge group={student.groupScope} />
                        </TableCell>
                        <TableCell className="text-xs">
                          {student.dormitory?.name ?? 'Belum ditempatkan'}
                        </TableCell>
                        <TableCell className="text-xs">
                          {student.class ? (
                            <>
                              <p className="font-medium">
                                {student.class.name}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                {student.class.track.name}
                              </p>
                            </>
                          ) : (
                            <span className="text-muted-foreground">
                              Tanpa kelas
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          <StudentStatusBadge status={student.status} />
                        </TableCell>
                      </TableRow>
                    )
                  })}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </CardContent>

        <CardFooter className="flex flex-col justify-between gap-3 border-t border-border/70 pt-4 sm:flex-row sm:items-center">
          <span className="text-xs text-muted-foreground">
            {studentsStatus === 'ready'
              ? `Halaman ${pagination.page} dari ${Math.max(1, pagination.totalPages)} (${pagination.total} santri)`
              : `Memuat halaman ${page}…`}
          </span>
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

      {/* Step 3: Target & Effective Date & Atomic Confirmation */}
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <GraduationCap aria-hidden="true" size={19} />
            </div>
            <div>
              <CardTitle>Langkah 3 — Tujuan &amp; Tanggal Efektif</CardTitle>
              <CardDescription>
                Hanya kelas berstatus <strong>Aktif</strong> (<code>active=true</code>)
                yang tersedia sebagai tujuan penempatan.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          {optionsStatus === 'loading' ? (
            <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
              <Loader2
                aria-hidden="true"
                className="animate-spin text-primary"
                size={20}
              />
              <p className="text-xs font-medium">
                Memuat daftar asrama dan kelas aktif tujuan…
              </p>
            </div>
          ) : optionsStatus === 'error' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  Gagal Memuat Opsi Tujuan (
                  {optionsErrorCode ?? 'SERVICE_UNAVAILABLE'})
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void onRetryOptions()}
                >
                  <RefreshCw aria-hidden="true" size={12} />
                  Coba lagi
                </Button>
              </AlertTitle>
              <AlertDescription>
                <p>
                  {optionsErrorMessage ??
                    'Formulir perpindahan ditahan hingga katalog tujuan berhasil dimuat.'}
                </p>
                {optionsRequestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {optionsRequestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          ) : (
            <form
              onSubmit={(e) =>
                void targetForm.handleSubmit(handleRequestConfirmation)(e)
              }
              noValidate
              className="space-y-4"
            >
              <div className="grid gap-4 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="enroll-effective-date">
                    Tanggal Efektif (WIB)
                  </Label>
                  <Input
                    id="enroll-effective-date"
                    type="date"
                    className="bg-background"
                    disabled={isSubmitting}
                    {...targetForm.register('date', {
                      onChange: () => {
                        setConfirmPayload(null)
                      },
                    })}
                  />
                  {targetForm.formState.errors.date?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {targetForm.formState.errors.date.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="enroll-target-dorm">
                    <Building2
                      aria-hidden="true"
                      size={13}
                      className="inline"
                    />{' '}
                    Asrama Tujuan
                  </Label>
                  <Select
                    value={selectedTargetDormId || '__none__'}
                    onValueChange={(value) => {
                      if (value === null) return
                      const nextId = value === '__none__' ? '' : value
                      targetForm.setValue('targetDormitoryId', nextId, {
                        shouldValidate: true,
                      })
                      targetForm.setValue('targetClassId', '', {
                        shouldValidate: false,
                      })
                      targetForm.clearErrors('targetClassId')
                      setConfirmPayload(null)
                    }}
                    disabled={isSubmitting || dormitories.length === 0}
                  >
                    <SelectTrigger
                      id="enroll-target-dorm"
                      className="w-full bg-background"
                    >
                      <SelectValue>
                        {selectedTargetDorm?.name ?? 'Pilih asrama tujuan…'}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">
                        Pilih asrama tujuan…
                      </SelectItem>
                      {dormitories.map((dorm) => (
                        <SelectItem key={dorm.id} value={dorm.id}>
                          {dorm.name} ({dorm.groupScope})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {targetForm.formState.errors.targetDormitoryId?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {targetForm.formState.errors.targetDormitoryId.message}
                    </p>
                  )}
                </div>

                {needsActiveClass && (
                  <div className="space-y-1.5">
                    <Label htmlFor="enroll-target-class">
                      <GraduationCap
                        aria-hidden="true"
                        size={13}
                        className="inline"
                      />{' '}
                      Kelas Aktif Tujuan
                    </Label>
                    <Select
                      value={selectedTargetClassId || '__none__'}
                      onValueChange={(value) => {
                        if (value === null) return
                        targetForm.setValue(
                          'targetClassId',
                          value === '__none__' ? '' : value,
                          { shouldValidate: true },
                        )
                        setConfirmPayload(null)
                      }}
                      disabled={
                        isSubmitting ||
                        !selectedTargetDormId ||
                        classesForTargetDorm.length === 0
                      }
                    >
                      <SelectTrigger
                        id="enroll-target-class"
                        className="w-full bg-background"
                      >
                        <SelectValue>
                          {selectedTargetClass
                            ? `${selectedTargetClass.name} — ${selectedTargetClass.trackName}`
                            : selectedTargetDormId
                              ? classesForTargetDorm.length > 0
                                ? 'Pilih kelas aktif tujuan…'
                                : 'Tidak ada kelas aktif di asrama ini'
                              : 'Pilih asrama tujuan dulu…'}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">
                          Pilih kelas aktif tujuan…
                        </SelectItem>
                        {classesForTargetDorm.map((cls) => (
                          <SelectItem key={cls.id} value={cls.id}>
                            {cls.name} — {cls.trackName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {targetForm.formState.errors.targetClassId?.message && (
                      <p className="text-xs font-medium text-destructive">
                        {targetForm.formState.errors.targetClassId.message}
                      </p>
                    )}
                    {noActiveClassesInDorm && (
                      <p className="text-xs text-amber-700 dark:text-amber-300">
                        Asrama tujuan tidak memiliki kelas berstatus Aktif (
                        <code>active=true</code>). Aktifkan atau buat kelas di
                        menu Asrama &amp; Struktur terlebih dahulu.
                      </p>
                    )}
                  </div>
                )}
              </div>

              {confirmPayload ? (
                <Alert className="border-amber-500/50 bg-amber-500/10">
                  <AlertTriangle
                    aria-hidden="true"
                    className="text-amber-600"
                  />
                  <AlertTitle>Konfirmasi Permintaan Batch Atomik</AlertTitle>
                  <AlertDescription className="space-y-3">
                    <p>
                      Anda akan menjalankan{' '}
                      <strong>{ENROLLMENT_MODE_LABELS[mode]}</strong> untuk{' '}
                      <strong>{selectedCount} santri</strong> ke{' '}
                      <strong>{selectedTargetDorm?.name}</strong>
                      {needsActiveClass && selectedTargetClass
                        ? ` — ${selectedTargetClass.name} (${selectedTargetClass.trackName})`
                        : ' (tanpa kelas)'}{' '}
                      per tanggal{' '}
                      <span className="font-mono">{confirmPayload.date}</span>{' '}
                      (WIB). Jika satu santri gagal validasi,{' '}
                      <strong>seluruh batch dibatalkan</strong> tanpa perubahan
                      sebagian.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        disabled={isSubmitting}
                        onClick={() => void handleExecuteBatch()}
                      >
                        {isSubmitting ? (
                          <>
                            <Loader2
                              aria-hidden="true"
                              size={14}
                              className="animate-spin"
                            />
                            Memproses Batch…
                          </>
                        ) : (
                          `Ya, Jalankan untuk ${selectedCount} Santri`
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isSubmitting}
                        onClick={() => setConfirmPayload(null)}
                      >
                        Batal
                      </Button>
                    </div>
                  </AlertDescription>
                </Alert>
              ) : (
                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4">
                  <span className="text-xs text-muted-foreground">
                    Terpilih: <strong>{selectedCount}</strong> dari maks.{' '}
                    {MAX_BATCH_STUDENTS} santri
                  </span>
                  <Button
                    type="submit"
                    disabled={
                      isSubmitting ||
                      selectedCount === 0 ||
                      noActiveClassesInDorm
                    }
                  >
                    <ArrowLeftRight aria-hidden="true" size={14} />
                    Tinjau &amp; Konfirmasi Batch
                  </Button>
                </div>
              )}
            </form>
          )}
        </CardContent>
      </Card>
    </section>
  )
}
