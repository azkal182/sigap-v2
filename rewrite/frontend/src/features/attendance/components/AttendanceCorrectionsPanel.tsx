import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  AlertTriangle,
  Check,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Info,
  Loader2,
  RefreshCw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
import { fetchDormitoryStructure } from '@/features/academic'
import type { AccessDormitory } from '@/features/access'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  correctAttendanceRecord,
  type AttendanceCorrectionRecord,
  type AttendanceStatus,
} from '../api/attendance'
import type { CorrectionRecordsStatus } from '../hooks/use-attendance-correction-records'
import {
  ATTENDANCE_STATUS_LABELS,
  ATTENDANCE_STATUS_OPTIONS,
  correctionFilterFormSchema,
  correctRecordFormSchema,
  formatJakartaDateLong,
  isUncertainMutationError,
  type CorrectionFilterFormValues,
  type CorrectRecordFormValues,
} from '../schemas/attendance-schemas'
import {
  AttendanceFeedbackAlert,
  type AttendanceMutationFeedback,
} from './AttendanceFeedbackAlert'
import { AttendanceStatusBadge } from './AttendanceStatusBadge'

const NONE_VALUE = '__none__'

export interface AttendanceCorrectionsPanelProps {
  initialDormitoryId: string
  classId: string
  date: string
  status: CorrectionRecordsStatus
  records: AttendanceCorrectionRecord[]
  pagination: ApiPaginationMeta
  page: number
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  manageableDormitories: AccessDormitory[]
  canViewDormitoryStructure: boolean
  onApplyQuery: (classId: string, date: string) => void
  onPageChange: (page: number) => void
  onReload: () => Promise<void>
  onUnauthenticated: () => void
}

interface DormClassesState {
  dormId: string
  items: Array<{ id: string; name: string; active: boolean | null }>
  loading: boolean
  error: string | null
}

export function AttendanceCorrectionsPanel({
  initialDormitoryId,
  classId,
  date,
  status,
  records,
  pagination,
  page,
  requestId,
  errorCode,
  errorMessage,
  manageableDormitories,
  canViewDormitoryStructure,
  onApplyQuery,
  onPageChange,
  onReload,
  onUnauthenticated,
}: AttendanceCorrectionsPanelProps) {
  const [selectedDormId, setSelectedDormId] = useState(initialDormitoryId)
  const [dormClasses, setDormClasses] = useState<DormClassesState>({
    dormId: '',
    items: [],
    loading: false,
    error: null,
  })
  const [editingRecord, setEditingRecord] =
    useState<AttendanceCorrectionRecord | null>(null)
  const [isMutating, setIsMutating] = useState(false)
  const [feedback, setFeedback] = useState<AttendanceMutationFeedback | null>(
    null,
  )

  const mutateControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      mutateControllerRef.current?.abort()
    }
  }, [])

  const filterForm = useForm<CorrectionFilterFormValues>({
    resolver: zodResolver(correctionFilterFormSchema),
    defaultValues: {
      classId,
      date,
    },
  })

  const watchedClassId =
    useWatch({ control: filterForm.control, name: 'classId' }) ?? ''

  const wantedDormId =
    canViewDormitoryStructure && selectedDormId ? selectedDormId : ''
  if (dormClasses.dormId !== wantedDormId) {
    setDormClasses({
      dormId: wantedDormId,
      items: [],
      loading: Boolean(wantedDormId),
      error: null,
    })
  }

  useEffect(() => {
    if (!wantedDormId) return
    const controller = new AbortController()
    void fetchDormitoryStructure(wantedDormId, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return
        const classes = res.data.tracks.flatMap((t) =>
          t.classes.map((c) => ({ id: c.id, name: c.name, active: c.active })),
        )
        setDormClasses({
          dormId: wantedDormId,
          items: classes,
          loading: false,
          error: null,
        })
      })
      .catch((error: unknown) => {
        if (
          controller.signal.aborted ||
          (error instanceof DOMException && error.name === 'AbortError')
        ) {
          return
        }
        if (error instanceof ApiClientError && error.status === 401) {
          onUnauthenticated()
          return
        }
        setDormClasses({
          dormId: wantedDormId,
          items: [],
          loading: false,
          error:
            error instanceof ApiClientError
              ? error.message
              : 'Gagal memuat daftar kelas asrama.',
        })
      })
    return () => controller.abort()
  }, [wantedDormId, onUnauthenticated])

  const editForm = useForm<CorrectRecordFormValues>({
    resolver: zodResolver(correctRecordFormSchema),
    defaultValues: { status: 'PRESENT', reason: '' },
  })

  const editStatusValue =
    useWatch({ control: editForm.control, name: 'status' }) ?? 'PRESENT'

  const startCorrection = (record: AttendanceCorrectionRecord) => {
    setFeedback(null)
    setEditingRecord(record)
    editForm.reset({
      status: record.status,
      reason: '',
    })
  }

  const handleCorrectSubmit = async (values: CorrectRecordFormValues) => {
    if (!editingRecord || isMutating) return
    mutateControllerRef.current?.abort()
    const controller = new AbortController()
    mutateControllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await correctAttendanceRecord(
        editingRecord.recordId,
        {
          expectedRevision: editingRecord.revision,
          status: values.status,
          reason: values.reason.trim(),
        },
        controller.signal,
      )
      if (!mountedRef.current || mutateControllerRef.current !== controller) {
        return
      }
      const studentName = editingRecord.name
      setEditingRecord(null)
      setFeedback({
        kind: 'success',
        title: 'Koreksi Absensi Berhasil Disimpan',
        message: `Status absensi ${studentName} diperbarui menjadi ${ATTENDANCE_STATUS_LABELS[values.status]}. Snapshot sumber dan catatan tetap dipertahankan dalam audit.`,
        requestId: response.meta.requestId || null,
      })
      await onReload()
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) return
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        if (error.status === 409) {
          setEditingRecord(null)
          setFeedback({
            kind: 'warning',
            title: 'Konflik Revisi — Data Absensi Telah Berubah',
            message: `${error.message} Data diperbarui oleh petugas lain sejak terakhir dimuat. Daftar koreksi dimuat ulang; periksa revisi terbaru sebelum mengoreksi lagi.`,
            code: error.code,
            requestId: error.requestId,
          })
          await onReload()
          return
        }
        if (isUncertainMutationError(error.status, error.code)) {
          setFeedback({
            kind: 'warning',
            title: 'Status Koreksi Absensi Belum Pasti',
            message: `${error.message} Muat ulang daftar koreksi untuk memeriksa apakah perubahan sudah tersimpan sebelum mencoba lagi.`,
            code: error.code,
            requestId: error.requestId,
          })
          return
        }
        setFeedback({
          kind: 'error',
          title: 'Gagal Menyimpan Koreksi Absensi',
          message: error.message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'warning',
          title: 'Status Koreksi Absensi Belum Pasti',
          message:
            'Koneksi terputus saat menyimpan koreksi. Muat ulang data sebelum mencoba lagi.',
          code: 'NETWORK_ERROR',
        })
      }
    } finally {
      if (mutateControllerRef.current === controller) {
        mutateControllerRef.current = null
      }
      if (mountedRef.current) setIsMutating(false)
    }
  }

  const dormLabel = useMemo(() => {
    if (!selectedDormId) return 'Pilih asrama…'
    const found = manageableDormitories.find((d) => d.id === selectedDormId)
    return found ? `${found.name} (${found.groupScope})` : 'Pilih asrama…'
  }, [selectedDormId, manageableDormitories])

  const classLabel = useMemo(() => {
    if (!selectedDormId) return 'Pilih asrama dulu'
    if (dormClasses.loading) return 'Memuat kelas…'
    if (!watchedClassId) return 'Pilih kelas…'
    const found = dormClasses.items.find((c) => c.id === watchedClassId)
    return found
      ? `${found.name}${found.active === false ? ' (Nonaktif)' : ''}`
      : 'Kelas terpilih'
  }, [selectedDormId, dormClasses.loading, dormClasses.items, watchedClassId])

  const reconciliationCount = useMemo(
    () => records.filter((r) => r.needsReconciliation).length,
    [records],
  )

  return (
    <div className="space-y-4">
      <Alert className="border-sky-500/30 bg-sky-500/5 text-foreground">
        <Info aria-hidden="true" className="text-sky-600" />
        <AlertTitle>Koreksi Record Operasional &amp; Arsip Legacy</AlertTitle>
        <AlertDescription>
          Seluruh record operasional maupun arsip legacy ditampilkan secara
          terpisah satu per satu (record ganda tidak digabung atau
          disembunyikan). Setiap koreksi memerlukan <strong>alasan</strong>{' '}
          serta mengirimkan <code>expectedRevision</code> untuk mencegah
          penimpaan perubahan bersamaan.
        </AlertDescription>
      </Alert>

      <AttendanceFeedbackAlert feedback={feedback} />

      <Card>
        <CardHeader className="border-b border-border/70">
          <div className="min-w-0">
            <CardTitle className="text-base">
              Pilih Kelas &amp; Tanggal Absensi
            </CardTitle>
            <CardDescription>
              Tampilkan record operasional dan arsip legacy pada kelas dan
              tanggal tertentu (WIB)
            </CardDescription>
          </div>
          {classId && date && (
            <CardAction>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={status === 'loading' || isMutating}
                onClick={() => void onReload()}
              >
                <RefreshCw
                  aria-hidden="true"
                  size={14}
                  className={status === 'loading' ? 'animate-spin' : undefined}
                />
                Muat Ulang
              </Button>
            </CardAction>
          )}
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          {!canViewDormitoryStructure && (
            <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100">
              <Info aria-hidden="true" className="text-amber-600" />
              <AlertTitle>Pencarian Kelas Lewat Asrama Tidak Aktif</AlertTitle>
              <AlertDescription>
                Akun Anda memiliki <code>attendance:correct</code> tanpa izin{' '}
                <code>dormitory:view</code> untuk menelusuri daftar kelas per
                asrama. Anda tetap dapat memasukkan UUID kelas secara langsung
                di bawah ini.
              </AlertDescription>
            </Alert>
          )}

          <form
            onSubmit={(e) =>
              void filterForm.handleSubmit((values) => {
                setEditingRecord(null)
                setFeedback(null)
                onApplyQuery(values.classId.trim(), values.date.trim())
              })(e)
            }
            noValidate
            className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-3.5"
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {canViewDormitoryStructure ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="correction-dormitory">Asrama</Label>
                    <Select
                      value={selectedDormId || NONE_VALUE}
                      onValueChange={(val) => {
                        const next = !val || val === NONE_VALUE ? '' : val
                        setSelectedDormId(next)
                        filterForm.setValue('classId', '')
                      }}
                    >
                      <SelectTrigger
                        id="correction-dormitory"
                        className="w-full bg-background"
                      >
                        <SelectValue>{dormLabel}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE_VALUE}>
                          Pilih asrama…
                        </SelectItem>
                        {manageableDormitories.map((dorm) => (
                          <SelectItem key={dorm.id} value={dorm.id}>
                            {dorm.name} ({dorm.groupScope})
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="correction-class">Kelas</Label>
                    <Select
                      value={watchedClassId || NONE_VALUE}
                      onValueChange={(val) =>
                        filterForm.setValue(
                          'classId',
                          !val || val === NONE_VALUE ? '' : val,
                          { shouldValidate: true },
                        )
                      }
                      disabled={!selectedDormId || dormClasses.loading}
                    >
                      <SelectTrigger
                        id="correction-class"
                        className="w-full bg-background"
                      >
                        <SelectValue>{classLabel}</SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value={NONE_VALUE}>
                          {dormClasses.items.length === 0
                            ? 'Belum ada kelas pada asrama ini'
                            : 'Pilih kelas…'}
                        </SelectItem>
                        {dormClasses.items.map((cls) => (
                          <SelectItem key={cls.id} value={cls.id}>
                            {cls.name}
                            {cls.active === false ? ' (Nonaktif)' : ''}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {dormClasses.error && (
                      <p className="text-xs font-medium text-destructive">
                        {dormClasses.error}
                      </p>
                    )}
                    {filterForm.formState.errors.classId?.message && (
                      <p className="text-xs font-medium text-destructive">
                        {filterForm.formState.errors.classId.message}
                      </p>
                    )}
                  </div>
                </>
              ) : (
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="correction-class-uuid">UUID Kelas</Label>
                  <Input
                    id="correction-class-uuid"
                    type="text"
                    placeholder="00000000-0000-4000-8000-000000000000"
                    className="bg-background font-mono text-xs"
                    {...filterForm.register('classId')}
                  />
                  {filterForm.formState.errors.classId?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {filterForm.formState.errors.classId.message}
                    </p>
                  )}
                </div>
              )}

              <div className="space-y-1.5">
                <Label htmlFor="correction-date">Tanggal (WIB)</Label>
                <Input
                  id="correction-date"
                  type="date"
                  className="bg-background"
                  {...filterForm.register('date')}
                />
                {filterForm.formState.errors.date?.message && (
                  <p className="text-xs font-medium text-destructive">
                    {filterForm.formState.errors.date.message}
                  </p>
                )}
              </div>
            </div>

            <div className="flex justify-end">
              <Button type="submit" size="sm">
                <Search aria-hidden="true" size={14} />
                Tampilkan Record Koreksi
              </Button>
            </div>
          </form>

          {status === 'idle' ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center">
              <p className="text-sm font-medium text-foreground">
                Pilih kelas dan tanggal untuk memuat data koreksi
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Data operasional dan arsip legacy akan ditampilkan berhalaman
                sesuai cakupan akses Anda.
              </p>
            </div>
          ) : status === 'loading' ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" size={16} className="animate-spin" />
              Memuat daftar record koreksi absensi…
            </div>
          ) : status === 'forbidden' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>
                Akses Koreksi Absensi Ditolak
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {errorMessage ??
                    'Akun Anda tidak memiliki izin attendance:correct atau cakupan untuk kelas tersebut.'}
                </p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          ) : status === 'not-found' ? (
            <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100">
              <Info aria-hidden="true" className="text-amber-600" />
              <AlertTitle>
                Kelas Tidak Ditemukan{errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {errorMessage ??
                    'Kelas tidak ditemukan atau berada di luar cakupan asrama Anda.'}
                </p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          ) : status === 'error' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>
                Gagal Memuat Record Koreksi
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  {errorMessage ??
                    'Terjadi gangguan layanan saat memuat data koreksi.'}
                </p>
                {requestId && (
                  <p className="font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void onReload()}
                >
                  Coba Lagi
                </Button>
              </AlertDescription>
            </Alert>
          ) : records.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center">
              <p className="text-sm font-medium text-foreground">
                Tidak ada record absensi pada {formatJakartaDateLong(date)} (
                {date})
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Belum terdapat catatan operasional maupun arsip legacy untuk
                kelas ini pada tanggal tersebut.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>
                  Menampilkan {records.length} dari {pagination.total} record
                  pada{' '}
                  <strong className="text-foreground">
                    {formatJakartaDateLong(date)} ({date})
                  </strong>
                </span>
                {reconciliationCount > 0 && (
                  <Badge variant="destructive" className="gap-1">
                    <AlertTriangle aria-hidden="true" size={11} />
                    {reconciliationCount} record legacy perlu rekonsiliasi
                    (ganda)
                  </Badge>
                )}
              </div>

              <ul className="space-y-2.5">
                {records.map((rec) => {
                  const isEditing = editingRecord?.recordId === rec.recordId
                  return (
                    <li
                      key={rec.recordId}
                      className={`space-y-3 rounded-xl border p-3.5 ${
                        rec.needsReconciliation
                          ? 'border-amber-500/50 bg-amber-500/5'
                          : 'border-border/80 bg-card'
                      }`}
                    >
                      <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-start">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-foreground">
                              {rec.name}
                            </span>
                            <AttendanceStatusBadge status={rec.status} />
                            <Badge variant="outline" className="font-mono text-[11px]">
                              Slot #{rec.slotNumber}
                            </Badge>
                            <Badge
                              variant="outline"
                              className={
                                rec.source === 'LEGACY'
                                  ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                                  : 'border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200'
                              }
                            >
                              {rec.source === 'LEGACY'
                                ? 'Arsip Legacy'
                                : 'Operasional'}
                            </Badge>
                            <Badge variant="secondary" className="font-mono text-[11px]">
                              Rev. {rec.revision}
                            </Badge>
                            {rec.needsReconciliation && (
                              <Badge variant="destructive" className="gap-1">
                                <AlertTriangle aria-hidden="true" size={11} />
                                Perlu Rekonsiliasi (Data Ganda)
                              </Badge>
                            )}
                          </div>
                          <p className="font-mono text-[11px] text-muted-foreground">
                            Record: {rec.recordId} · Jadwal: {rec.scheduleId}
                          </p>
                        </div>

                        {!isEditing && (
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={isMutating}
                            onClick={() => startCorrection(rec)}
                          >
                            <Edit3 aria-hidden="true" size={12} />
                            Koreksi
                          </Button>
                        )}
                      </div>

                      {isEditing && (
                        <form
                          onSubmit={(e) =>
                            void editForm.handleSubmit(handleCorrectSubmit)(e)
                          }
                          noValidate
                          className="space-y-3 rounded-lg border border-primary/35 bg-muted/25 p-3.5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <p className="text-xs font-semibold text-foreground">
                              Koreksi Status {rec.name} (Revisi diharapkan:{' '}
                              {rec.revision})
                            </p>
                            <Button
                              type="button"
                              size="icon-xs"
                              variant="ghost"
                              aria-label="Tutup form koreksi"
                              disabled={isMutating}
                              onClick={() => setEditingRecord(null)}
                            >
                              <X aria-hidden="true" size={13} />
                            </Button>
                          </div>

                          <div className="grid gap-3 sm:grid-cols-3">
                            <div className="space-y-1.5">
                              <Label htmlFor={`correct-status-${rec.recordId}`}>
                                Status Baru
                              </Label>
                              <Select
                                value={editStatusValue}
                                onValueChange={(val) => {
                                  if (
                                    val &&
                                    ATTENDANCE_STATUS_OPTIONS.includes(
                                      val as AttendanceStatus,
                                    )
                                  ) {
                                    editForm.setValue(
                                      'status',
                                      val as AttendanceStatus,
                                      { shouldValidate: true },
                                    )
                                  }
                                }}
                                disabled={isMutating}
                              >
                                <SelectTrigger
                                  id={`correct-status-${rec.recordId}`}
                                  className="w-full bg-background"
                                >
                                  <SelectValue>
                                    {ATTENDANCE_STATUS_LABELS[editStatusValue]}
                                  </SelectValue>
                                </SelectTrigger>
                                <SelectContent>
                                  {ATTENDANCE_STATUS_OPTIONS.map((opt) => (
                                    <SelectItem key={opt} value={opt}>
                                      {ATTENDANCE_STATUS_LABELS[opt]}
                                    </SelectItem>
                                  ))}
                                </SelectContent>
                              </Select>
                            </div>

                            <div className="space-y-1.5 sm:col-span-2">
                              <Label htmlFor={`correct-reason-${rec.recordId}`}>
                                Alasan Koreksi (Wajib)
                              </Label>
                              <Input
                                id={`correct-reason-${rec.recordId}`}
                                type="text"
                                placeholder="Contoh: Santri hadir terlambat dan telah melapor"
                                className="bg-background"
                                disabled={isMutating}
                                {...editForm.register('reason')}
                              />
                              {editForm.formState.errors.reason?.message && (
                                <p className="text-xs font-medium text-destructive">
                                  {editForm.formState.errors.reason.message}
                                </p>
                              )}
                            </div>
                          </div>

                          <div className="flex justify-end gap-2">
                            <Button
                              type="button"
                              size="xs"
                              variant="outline"
                              disabled={isMutating}
                              onClick={() => setEditingRecord(null)}
                            >
                              Batal
                            </Button>
                            <Button
                              type="submit"
                              size="xs"
                              disabled={isMutating}
                            >
                              {isMutating ? (
                                <>
                                  <Loader2
                                    aria-hidden="true"
                                    size={12}
                                    className="animate-spin"
                                  />
                                  Menyimpan Koreksi…
                                </>
                              ) : (
                                <>
                                  <Check aria-hidden="true" size={12} />
                                  Simpan Koreksi
                                </>
                              )}
                            </Button>
                          </div>
                        </form>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </CardContent>

        {status === 'ready' && pagination.totalPages > 1 && (
          <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70">
            <p className="text-xs text-muted-foreground">
              Halaman {pagination.page} dari {pagination.totalPages} (total{' '}
              {pagination.total} record)
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={page <= 1}
                onClick={() => onPageChange(page - 1)}
              >
                <ChevronLeft aria-hidden="true" size={14} />
                Sebelumnya
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={page >= pagination.totalPages}
                onClick={() => onPageChange(page + 1)}
              >
                Berikutnya
                <ChevronRight aria-hidden="true" size={14} />
              </Button>
            </div>
          </CardFooter>
        )}
      </Card>
    </div>
  )
}
