import { zodResolver } from '@hookform/resolvers/zod'
import {
  Award,
  CheckCircle2,
  Edit3,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from 'lucide-react'
import { useCallback, useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import {
  AsyncCombobox,
  ConfirmDialog,
  FeedbackAlert,
  PaginationBar,
  type AsyncComboboxOption,
  type FeedbackMessage,
} from '@/components/shared'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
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
import { Textarea } from '@/components/ui/textarea'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  cancelExamRegistration,
  createExamRegistration,
  lookupExamSksVersions,
  lookupExamStudents,
  upsertExamResult,
  type ExamRegistration,
} from '../api/exams'
import type { ExamListStatus } from '../hooks/use-exam-registrations'
import {
  createExamRegistrationFormSchema,
  formatJakartaDateTime,
  gradeExamFormSchema,
  localInputToJakartaRfc3339,
  type CreateExamRegistrationFormValues,
  type GradeExamFormValues,
} from '../schemas/exam-schemas'

const ALL_VALUE = '__all__'

export type ExamStatusFilter = '' | 'PENDING' | 'COMPLETED' | 'CANCELLED'
export type ExamSourceFilter = '' | 'OPERATIONAL' | 'LEGACY'

export interface ExamRegistrationsPanelProps {
  status: ExamListStatus
  items: ExamRegistration[]
  pagination: ApiPaginationMeta | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  canCreate: boolean
  canUpdate: boolean
  canCorrect: boolean
  statusFilter: ExamStatusFilter
  sourceFilter: ExamSourceFilter
  search: string
  onApplyFilters: (
    nextStatus: ExamStatusFilter,
    nextSource: ExamSourceFilter,
    nextSearch: string,
  ) => void
  onResetFilters: () => void
  onPageChange: (page: number) => void
  onReload: () => Promise<void>
  onUnauthenticated: () => void
}

function renderStatusBadges(item: ExamRegistration) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {item.status === 'PENDING' ? (
        <Badge
          variant="secondary"
          className="bg-amber-500/15 text-amber-800 dark:text-amber-300"
        >
          Menunggu Nilai
        </Badge>
      ) : item.status === 'CANCELLED' ? (
        <Badge variant="outline" className="text-muted-foreground">
          Dibatalkan
        </Badge>
      ) : item.result?.passed ? (
        <Badge
          variant="secondary"
          className="gap-1 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300"
        >
          <CheckCircle2 aria-hidden="true" className="size-3" />
          Lulus ({item.result.score})
        </Badge>
      ) : item.result ? (
        <Badge variant="destructive" className="gap-1">
          <XCircle aria-hidden="true" className="size-3" />
          Tidak Lulus ({item.result.score})
        </Badge>
      ) : (
        <Badge variant="outline">Selesai</Badge>
      )}
      {item.result && (
        <Badge variant="outline" className="font-mono text-[10px]">
          Percobaan #{item.result.attemptNumber}
        </Badge>
      )}
      {item.source === 'LEGACY' && (
        <Badge variant="outline" className="text-[10px]">
          Migrasi Legacy
        </Badge>
      )}
    </div>
  )
}

export function ExamRegistrationsPanel({
  status,
  items,
  pagination,
  requestId,
  errorCode,
  errorMessage,
  canCreate,
  canUpdate,
  canCorrect,
  statusFilter,
  sourceFilter,
  search,
  onApplyFilters,
  onResetFilters,
  onPageChange,
  onReload,
  onUnauthenticated,
}: ExamRegistrationsPanelProps) {
  const [draftStatus, setDraftStatus] = useState<ExamStatusFilter>(statusFilter)
  const [draftSource, setDraftSource] = useState<ExamSourceFilter>(sourceFilter)
  const [draftSearch, setDraftSearch] = useState(search)
  const [showCreateDialog, setShowCreateDialog] = useState(false)
  const [selectedStudent, setSelectedStudent] =
    useState<AsyncComboboxOption | null>(null)
  const [selectedStudentTrackId, setSelectedStudentTrackId] = useState<
    string | null
  >(null)
  const [selectedSks, setSelectedSks] = useState<AsyncComboboxOption | null>(
    null,
  )
  const [studentTrackMap, setStudentTrackMap] = useState<
    Record<string, string | null>
  >({})
  const [grading, setGrading] = useState<ExamRegistration | null>(null)
  const [confirmCancelTarget, setConfirmCancelTarget] =
    useState<ExamRegistration | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [isMutating, setIsMutating] = useState(false)
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)

  const createForm = useForm<CreateExamRegistrationFormValues>({
    resolver: zodResolver(createExamRegistrationFormSchema),
    defaultValues: {
      studentId: '',
      sksVersionId: '',
      scheduledLocal: '',
    },
  })

  const gradeForm = useForm<GradeExamFormValues>({
    resolver: zodResolver(gradeExamFormSchema),
    defaultValues: {
      score: '',
      reason: '',
    },
  })

  const loadStudentOptions = useCallback(
    async (query: string): Promise<AsyncComboboxOption[]> => {
      try {
        const list = await lookupExamStudents(query)
        setStudentTrackMap((prev) => {
          const next = { ...prev }
          for (const s of list) {
            next[s.id] = s.trackId
          }
          return next
        })
        return list.map((s) => ({
          value: s.id,
          label: `${s.name} (${s.nis})`,
          description: [s.dormitoryName, s.className, s.trackName]
            .filter(Boolean)
            .join(' · '),
        }))
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          onUnauthenticated()
        }
        throw err
      }
    },
    [onUnauthenticated],
  )

  const loadSksOptions = useCallback(
    async (query: string): Promise<AsyncComboboxOption[]> => {
      try {
        const list = await lookupExamSksVersions({
          search: query,
          trackId: selectedStudentTrackId ?? undefined,
        })
        return list.map((sks) => ({
          value: sks.id,
          label: sks.name,
          description: `${sks.trackName} · KKM ${sks.passingGrade}`,
        }))
      } catch (err) {
        if (err instanceof ApiClientError && err.status === 401) {
          onUnauthenticated()
        }
        throw err
      }
    },
    [onUnauthenticated, selectedStudentTrackId],
  )

  const openCreateDialog = () => {
    setFeedback(null)
    setSelectedStudent(null)
    setSelectedStudentTrackId(null)
    setSelectedSks(null)
    createForm.reset({
      studentId: '',
      sksVersionId: '',
      scheduledLocal: '',
    })
    setShowCreateDialog(true)
  }

  const handleCreate = async (values: CreateExamRegistrationFormValues) => {
    if (isMutating) return
    setIsMutating(true)
    setFeedback(null)
    try {
      const scheduledAt = localInputToJakartaRfc3339(values.scheduledLocal)
      const res = await createExamRegistration({
        studentId: values.studentId.trim(),
        sksVersionId: values.sksVersionId.trim(),
        scheduledAt,
      })
      setShowCreateDialog(false)
      setSelectedStudent(null)
      setSelectedStudentTrackId(null)
      setSelectedSks(null)
      createForm.reset()
      const msg = `${res.data.studentName} (${res.data.studentNis}) terdaftar untuk ujian "${res.data.sksName}".`
      toast.success('Pendaftaran Ujian Tercatat', { description: msg })
      setFeedback({
        kind: 'success',
        title: 'Pendaftaran Ujian Tercatat',
        message: msg,
        requestId: res.meta.requestId,
      })
      await onReload()
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        toast.error('Gagal Mendaftarkan Ujian', { description: error.message })
        setFeedback({
          kind: 'error',
          title: 'Gagal Mendaftarkan Ujian',
          code: error.code,
          message: error.message,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Mendaftarkan Ujian',
          message: 'Terjadi gangguan jaringan saat mendaftarkan ujian.',
        })
      }
    } finally {
      setIsMutating(false)
    }
  }

  const handleConfirmCancel = async () => {
    if (!confirmCancelTarget || isMutating) return
    const item = confirmCancelTarget
    setIsMutating(true)
    setBusyId(item.id)
    setFeedback(null)
    try {
      const res = await cancelExamRegistration(item.id, {
        expectedRevision: item.revision,
      })
      setConfirmCancelTarget(null)
      const msg = `Pendaftaran ujian "${res.data.sksName}" untuk ${res.data.studentName} dibatalkan.`
      toast.success('Pendaftaran Dibatalkan', { description: msg })
      setFeedback({
        kind: 'success',
        title: 'Pendaftaran Dibatalkan',
        message: msg,
        requestId: res.meta.requestId,
      })
      await onReload()
    } catch (error) {
      setConfirmCancelTarget(null)
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        toast.error('Gagal Membatalkan Pendaftaran', {
          description: error.message,
        })
        setFeedback({
          kind: 'error',
          title: 'Gagal Membatalkan Pendaftaran',
          code: error.code,
          message: error.message,
          requestId: error.requestId,
        })
        if (error.status === 409) await onReload()
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Membatalkan Pendaftaran',
          message: 'Terjadi gangguan jaringan saat membatalkan pendaftaran.',
        })
      }
    } finally {
      setIsMutating(false)
      setBusyId(null)
    }
  }

  const openGradeDialog = (item: ExamRegistration) => {
    setGrading(item)
    setFeedback(null)
    gradeForm.reset({
      score: item.result ? String(item.result.score) : '',
      reason: '',
    })
  }

  const handleUpsertResult = async (values: GradeExamFormValues) => {
    if (!grading || isMutating) return
    const isCorrection = grading.result !== null
    if (isCorrection && !values.reason.trim()) {
      gradeForm.setError('reason', {
        message: 'Alasan koreksi wajib diisi untuk mengubah nilai tersimpan.',
      })
      return
    }
    setIsMutating(true)
    setFeedback(null)
    try {
      const score = Number(values.score)
      const res = await upsertExamResult(grading.id, {
        score,
        expectedRevision: isCorrection
          ? (grading.result?.revision ?? 0)
          : grading.revision,
        reason: isCorrection ? values.reason.trim() : null,
      })
      setGrading(null)
      const passedText = res.data.result?.passed ? 'LULUS' : 'TIDAK LULUS'
      const title = isCorrection
        ? 'Koreksi Nilai Tersimpan'
        : 'Nilai Ujian Disimpan'
      const msg = `${res.data.studentName} — ${res.data.sksName}: nilai ${res.data.result?.score} (KKM ${res.data.result?.passingGradeSnapshot}, ${passedText}, percobaan #${res.data.result?.attemptNumber}).`
      toast.success(title, { description: msg })
      setFeedback({
        kind: 'success',
        title,
        message: msg,
        requestId: res.meta.requestId,
      })
      await onReload()
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        toast.error('Gagal Menyimpan Nilai', { description: error.message })
        setFeedback({
          kind: 'error',
          title: 'Gagal Menyimpan Nilai',
          code: error.code,
          message: error.message,
          requestId: error.requestId,
        })
        if (error.status === 409) {
          setGrading(null)
          await onReload()
        }
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Menyimpan Nilai',
          message: 'Terjadi gangguan jaringan saat menyimpan nilai ujian.',
        })
      }
    } finally {
      setIsMutating(false)
    }
  }

  const handleFilterSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    onApplyFilters(draftStatus, draftSource, draftSearch.trim())
  }

  return (
    <div className="space-y-4">
      <FeedbackAlert feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Dialog Pendaftaran Ujian */}
      <Dialog
        open={showCreateDialog}
        onOpenChange={(nextOpen) => {
          if (!isMutating) setShowCreateDialog(nextOpen)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Daftarkan Ujian SKS</DialogTitle>
            <DialogDescription>
              Pilih santri aktif dan versi SKS yang diujikan. Sistem mencegah
              pendaftaran ganda pada santri dan SKS yang sama di tanggal WIB
              yang sama.
            </DialogDescription>
          </DialogHeader>

          <form
            className="space-y-4"
            onSubmit={createForm.handleSubmit(handleCreate)}
          >
            <div className="space-y-1.5">
              <Label htmlFor="exam-create-student">Cari Santri Aktif</Label>
              <AsyncCombobox
                id="exam-create-student"
                value={selectedStudent?.value ?? ''}
                selectedOption={selectedStudent}
                loadOptions={loadStudentOptions}
                placeholder="Ketik nama atau NIS santri..."
                emptyMessage="Santri aktif tidak ditemukan dalam cakupan Anda."
                disabled={isMutating}
                invalid={Boolean(createForm.formState.errors.studentId)}
                onSelect={(option) => {
                  setSelectedStudent(option)
                  setSelectedStudentTrackId(
                    option ? (studentTrackMap[option.value] ?? null) : null,
                  )
                  setSelectedSks(null)
                  createForm.setValue('studentId', option?.value ?? '', {
                    shouldValidate: true,
                  })
                  createForm.setValue('sksVersionId', '', {
                    shouldValidate: false,
                  })
                }}
              />
              {createForm.formState.errors.studentId && (
                <p className="text-xs text-destructive">
                  {createForm.formState.errors.studentId.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="exam-create-sks">Cari Versi SKS</Label>
              <AsyncCombobox
                id="exam-create-sks"
                value={selectedSks?.value ?? ''}
                selectedOption={selectedSks}
                loadOptions={loadSksOptions}
                placeholder="Ketik nama SKS atau nama fan..."
                emptyMessage="Versi SKS aktif tidak ditemukan dalam cakupan."
                disabled={isMutating}
                invalid={Boolean(createForm.formState.errors.sksVersionId)}
                onSelect={(option) => {
                  setSelectedSks(option)
                  createForm.setValue('sksVersionId', option?.value ?? '', {
                    shouldValidate: true,
                  })
                }}
              />
              {selectedStudentTrackId && (
                <p className="text-[11px] text-muted-foreground">
                  Menampilkan SKS sesuai fan kelas santri yang dipilih.
                </p>
              )}
              {createForm.formState.errors.sksVersionId && (
                <p className="text-xs text-destructive">
                  {createForm.formState.errors.sksVersionId.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="exam-create-sched">
                Jadwal Ujian (WIB, opsional — default sekarang)
              </Label>
              <Input
                id="exam-create-sched"
                type="datetime-local"
                disabled={isMutating}
                {...createForm.register('scheduledLocal')}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isMutating}
                onClick={() => setShowCreateDialog(false)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={isMutating}>
                {isMutating && (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                )}
                Simpan Pendaftaran
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Input / Koreksi Nilai */}
      <Dialog
        open={Boolean(grading)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !isMutating) setGrading(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              {grading?.result ? 'Koreksi Nilai Ujian' : 'Input Nilai Ujian'}
            </DialogTitle>
            <DialogDescription>
              {grading
                ? `${grading.studentName} (${grading.studentNis}) — ${grading.sksName} · KKM ${grading.result?.passingGradeSnapshot ?? grading.passingGrade}`
                : ''}
            </DialogDescription>
          </DialogHeader>

          <form
            className="space-y-4"
            onSubmit={gradeForm.handleSubmit(handleUpsertResult)}
          >
            <div className="space-y-1.5">
              <Label htmlFor="exam-grade-score">Nilai (0–100)</Label>
              <Input
                id="exam-grade-score"
                type="number"
                step="0.5"
                min={0}
                max={100}
                disabled={isMutating}
                {...gradeForm.register('score')}
              />
              {gradeForm.formState.errors.score && (
                <p className="text-xs text-destructive">
                  {gradeForm.formState.errors.score.message}
                </p>
              )}
            </div>

            {grading?.result && (
              <div className="space-y-1.5">
                <Label htmlFor="exam-grade-reason">
                  Alasan Koreksi (wajib)
                </Label>
                <Textarea
                  id="exam-grade-reason"
                  rows={2}
                  placeholder="Contoh: Koreksi salah ketik lembar penilaian"
                  disabled={isMutating}
                  {...gradeForm.register('reason')}
                />
                {gradeForm.formState.errors.reason && (
                  <p className="text-xs text-destructive">
                    {gradeForm.formState.errors.reason.message}
                  </p>
                )}
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isMutating}
                onClick={() => setGrading(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={isMutating}>
                {isMutating && (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                )}
                {grading?.result ? 'Simpan Koreksi Nilai' : 'Simpan Nilai'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Konfirmasi Batalkan Pendaftaran */}
      <ConfirmDialog
        open={Boolean(confirmCancelTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !busyId) setConfirmCancelTarget(null)
        }}
        title="Batalkan Pendaftaran Ujian?"
        description={
          confirmCancelTarget
            ? `Pendaftaran ujian "${confirmCancelTarget.sksName}" untuk ${confirmCancelTarget.studentName} (${confirmCancelTarget.studentNis}) akan dibatalkan dan tidak bisa dinilai.`
            : ''
        }
        confirmLabel="Ya, Batalkan"
        variant="destructive"
        isPending={Boolean(busyId)}
        onConfirm={handleConfirmCancel}
      />

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Award aria-hidden="true" className="size-4 text-primary" />
              Daftar Pendaftaran &amp; Penilaian Ujian SKS
            </CardTitle>
            <CardDescription>
              Kelola pendaftaran ujian, input nilai, koreksi nilai berizin
              khusus, serta arsip ujian hasil migrasi legacy.
            </CardDescription>
          </div>
          <CardAction>
            <div className="flex flex-wrap items-center gap-2">
              {canCreate && (
                <Button type="button" size="sm" onClick={openCreateDialog}>
                  <Plus aria-hidden="true" className="size-4" />
                  Daftar Ujian
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={status === 'loading'}
                onClick={() => void onReload()}
              >
                <RefreshCw aria-hidden="true" className="size-3.5" />
                Muat Ulang
              </Button>
            </div>
          </CardAction>
        </CardHeader>

        <CardContent className="space-y-4">
          <form
            onSubmit={handleFilterSubmit}
            className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2 lg:grid-cols-4"
          >
            <div className="space-y-1">
              <Label htmlFor="exam-filter-status" className="text-xs">
                Status Pendaftaran
              </Label>
              <Select
                value={draftStatus || ALL_VALUE}
                onValueChange={(val) =>
                  setDraftStatus(
                    val === ALL_VALUE ? '' : (val as ExamStatusFilter),
                  )
                }
              >
                <SelectTrigger id="exam-filter-status" className="w-full">
                  <SelectValue placeholder="Semua status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>Semua status</SelectItem>
                  <SelectItem value="PENDING">Menunggu Nilai</SelectItem>
                  <SelectItem value="COMPLETED">Selesai Dinilai</SelectItem>
                  <SelectItem value="CANCELLED">Dibatalkan</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="exam-filter-source" className="text-xs">
                Sumber Data
              </Label>
              <Select
                value={draftSource || ALL_VALUE}
                onValueChange={(val) =>
                  setDraftSource(
                    val === ALL_VALUE ? '' : (val as ExamSourceFilter),
                  )
                }
              >
                <SelectTrigger id="exam-filter-source" className="w-full">
                  <SelectValue placeholder="Semua sumber" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>Semua sumber</SelectItem>
                  <SelectItem value="OPERATIONAL">Operasional Baru</SelectItem>
                  <SelectItem value="LEGACY">Migrasi Legacy</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="exam-filter-search" className="text-xs">
                Cari Santri / SKS
              </Label>
              <Input
                id="exam-filter-search"
                placeholder="Nama santri, NIS, atau SKS..."
                value={draftSearch}
                onChange={(e) => setDraftSearch(e.target.value)}
              />
            </div>

            <div className="flex items-end gap-2">
              <Button
                type="submit"
                size="sm"
                className="flex-1"
                disabled={status === 'loading'}
              >
                Terapkan
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                aria-label="Reset filter"
                title="Reset filter"
                disabled={status === 'loading'}
                onClick={() => {
                  setDraftStatus('')
                  setDraftSource('')
                  setDraftSearch('')
                  onResetFilters()
                }}
              >
                <RotateCcw aria-hidden="true" className="size-3.5" />
              </Button>
            </div>
          </form>

          {status === 'loading' || status === 'idle' ? (
            <div className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" className="size-4 animate-spin" />
              <span>Memuat daftar pendaftaran ujian...</span>
            </div>
          ) : status === 'forbidden' ? (
            <Alert variant="destructive">
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>Akses Ujian Ditolak</AlertTitle>
              <AlertDescription>
                {errorMessage ??
                  'Akun Anda tidak memiliki izin melihat pendaftaran ujian SKS.'}
              </AlertDescription>
            </Alert>
          ) : status === 'error' ? (
            <Alert variant="destructive">
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>
                Gagal Memuat Data {errorCode ? `(${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription>
                {errorMessage}
                {requestId ? ` (ID: ${requestId})` : ''}
              </AlertDescription>
            </Alert>
          ) : items.length === 0 ? (
            <div className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">
              Belum ada pendaftaran ujian pada filter saat ini.
            </div>
          ) : (
            <>
              {/* Tampilan Kartu Mobile */}
              <div className="space-y-3 md:hidden">
                {items.map((item) => (
                  <div
                    key={item.id}
                    className="space-y-2.5 rounded-lg border bg-card p-3.5 shadow-2xs"
                  >
                    <div>
                      <p className="font-medium text-foreground">
                        {item.studentName}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {item.studentNis} · {item.dormitoryName}
                      </p>
                    </div>

                    {renderStatusBadges(item)}

                    <div className="space-y-1 text-xs">
                      <p className="font-medium text-foreground">
                        {item.sksName}
                      </p>
                      <p className="text-muted-foreground">
                        {item.trackName ?? '-'} · KKM{' '}
                        {item.result?.passingGradeSnapshot ?? item.passingGrade}
                      </p>
                      <p className="text-muted-foreground">
                        Jadwal: {formatJakartaDateTime(item.scheduledAt)}
                      </p>
                    </div>

                    <div className="flex flex-wrap gap-2 border-t pt-2.5">
                      {item.status === 'PENDING' && canUpdate && (
                        <>
                          <Button
                            type="button"
                            size="sm"
                            className="flex-1"
                            disabled={isMutating}
                            onClick={() => openGradeDialog(item)}
                          >
                            Input Nilai
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={busyId === item.id || isMutating}
                            onClick={() => setConfirmCancelTarget(item)}
                          >
                            Batalkan
                          </Button>
                        </>
                      )}
                      {item.status === 'COMPLETED' &&
                        item.result &&
                        canCorrect && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            className="flex-1"
                            disabled={isMutating}
                            onClick={() => openGradeDialog(item)}
                          >
                            <Edit3 aria-hidden="true" className="size-3.5" />
                            Koreksi Nilai
                          </Button>
                        )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Tampilan Tabel Desktop */}
              <div className="hidden rounded-lg border md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Santri</TableHead>
                      <TableHead>SKS &amp; Fan</TableHead>
                      <TableHead>Jadwal</TableHead>
                      <TableHead>Status &amp; Hasil</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((item) => (
                      <TableRow key={item.id}>
                        <TableCell>
                          <div className="font-medium">{item.studentName}</div>
                          <div className="text-xs text-muted-foreground">
                            {item.studentNis} · {item.dormitoryName}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="font-medium">{item.sksName}</div>
                          <div className="text-xs text-muted-foreground">
                            {item.trackName ?? '-'} · KKM{' '}
                            {item.result?.passingGradeSnapshot ??
                              item.passingGrade}
                          </div>
                        </TableCell>
                        <TableCell className="text-xs">
                          {formatJakartaDateTime(item.scheduledAt)}
                        </TableCell>
                        <TableCell>{renderStatusBadges(item)}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            {item.status === 'PENDING' && canUpdate && (
                              <>
                                <Button
                                  type="button"
                                  size="xs"
                                  disabled={isMutating}
                                  onClick={() => openGradeDialog(item)}
                                >
                                  Input Nilai
                                </Button>
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  disabled={busyId === item.id || isMutating}
                                  onClick={() => setConfirmCancelTarget(item)}
                                >
                                  Batalkan
                                </Button>
                              </>
                            )}
                            {item.status === 'COMPLETED' &&
                              item.result &&
                              canCorrect && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  disabled={isMutating}
                                  onClick={() => openGradeDialog(item)}
                                >
                                  <Edit3 aria-hidden="true" className="size-3" />
                                  Koreksi Nilai
                                </Button>
                              )}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}

          {pagination && pagination.totalPages > 0 && (
            <PaginationBar
              page={pagination.page}
              totalPages={pagination.totalPages}
              total={pagination.total}
              itemLabel="pendaftaran"
              disabled={status === 'loading'}
              onPageChange={onPageChange}
            />
          )}
        </CardContent>
      </Card>
    </div>
  )
}
