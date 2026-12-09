import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  XCircle,
} from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  cancelExamRegistration,
  createExamRegistration,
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
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [grading, setGrading] = useState<ExamRegistration | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [isMutating, setIsMutating] = useState(false)
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error'
    title: string
    message: string
    requestId?: string | null
  } | null>(null)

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

  const handleCreate = async (values: CreateExamRegistrationFormValues) => {
    if (isMutating) return
    setIsMutating(true)
    setFeedback(null)
    try {
      const res = await createExamRegistration({
        studentId: values.studentId.trim(),
        sksVersionId: values.sksVersionId.trim(),
        scheduledAt: localInputToJakartaRfc3339(values.scheduledLocal),
      })
      setShowCreateForm(false)
      createForm.reset()
      setFeedback({
        kind: 'success',
        title: 'Pendaftaran Ujian Tercatat',
        message: `${res.data.studentName} (${res.data.studentNis}) terdaftar pada ujian "${res.data.sksName}".`,
        requestId: res.meta.requestId,
      })
      await onReload()
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        setFeedback({
          kind: 'error',
          title: `Gagal Mendaftarkan Ujian (${error.code})`,
          message: error.message,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Mendaftarkan Ujian',
          message: 'Terjadi gangguan jaringan saat menyimpan pendaftaran.',
        })
      }
    } finally {
      setIsMutating(false)
    }
  }

  const handleCancel = async (item: ExamRegistration) => {
    if (isMutating) return
    setIsMutating(true)
    setBusyId(item.id)
    setFeedback(null)
    try {
      const res = await cancelExamRegistration(item.id, {
        expectedRevision: item.revision,
      })
      setFeedback({
        kind: 'success',
        title: 'Pendaftaran Dibatalkan',
        message: `Pendaftaran ujian "${res.data.sksName}" untuk ${res.data.studentName} telah dibatalkan.`,
        requestId: res.meta.requestId,
      })
      await onReload()
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        setFeedback({
          kind: 'error',
          title: `Gagal Membatalkan (${error.code})`,
          message: error.message,
          requestId: error.requestId,
        })
        if (error.status === 409) await onReload()
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Membatalkan',
          message: 'Terjadi gangguan jaringan saat membatalkan pendaftaran.',
        })
      }
    } finally {
      setIsMutating(false)
      setBusyId(null)
    }
  }

  const openGradeForm = (item: ExamRegistration) => {
    setGrading(item)
    setFeedback(null)
    gradeForm.reset({
      score: item.result ? String(item.result.score) : '',
      reason: '',
    })
  }

  const handleGrade = async (values: GradeExamFormValues) => {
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
      const res = await upsertExamResult(grading.id, {
        score: Number(values.score),
        expectedRevision: isCorrection
          ? grading.result!.revision
          : grading.revision,
        reason: isCorrection ? values.reason.trim() : null,
      })
      setGrading(null)
      const r = res.data.result
      setFeedback({
        kind: 'success',
        title: isCorrection ? 'Koreksi Nilai Disimpan' : 'Nilai Ujian Disimpan',
        message: r
          ? `${res.data.studentName} memperoleh nilai ${r.score} (KKM ${r.passingGradeSnapshot}) — ${r.passed ? 'Lulus' : 'Belum Lulus'} (Percobaan ke-${r.attemptNumber}).`
          : 'Hasil ujian tersimpan.',
        requestId: res.meta.requestId,
      })
      await onReload()
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        setFeedback({
          kind: 'error',
          title: `Gagal Menyimpan Nilai (${error.code})`,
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

  const currentPage = pagination?.page ?? 1
  const totalPages = pagination?.totalPages ?? 0

  return (
    <div className="space-y-4">
      {feedback && (
        <Alert
          variant={feedback.kind === 'error' ? 'destructive' : 'default'}
          className={
            feedback.kind === 'success'
              ? 'border-emerald-500/40 bg-emerald-500/5 text-foreground'
              : 'border-destructive/30 bg-destructive/5'
          }
        >
          {feedback.kind === 'success' ? (
            <CheckCircle2 aria-hidden="true" className="text-emerald-600" />
          ) : (
            <AlertCircle aria-hidden="true" />
          )}
          <AlertTitle>{feedback.title}</AlertTitle>
          <AlertDescription>
            <p>{feedback.message}</p>
            {feedback.requestId && (
              <p className="mt-1 font-mono text-xs opacity-80">
                ID permintaan: {feedback.requestId}
              </p>
            )}
          </AlertDescription>
        </Alert>
      )}

      {showCreateForm && canCreate && (
        <Card className="border-primary/40">
          <CardHeader className="border-b border-border/70">
            <CardTitle className="text-base">
              Daftarkan Santri ke Ujian SKS
            </CardTitle>
            <CardDescription>
              Masukkan UUID santri aktif dan UUID versi SKS. Duplikasi pada
              tanggal WIB yang sama akan ditolak.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            <form
              onSubmit={createForm.handleSubmit((v) => void handleCreate(v))}
              className="space-y-3"
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="exam-reg-student">UUID Santri Aktif</Label>
                  <Input
                    id="exam-reg-student"
                    placeholder="00000000-0000-4000-8000-000000009001"
                    className="font-mono text-xs"
                    {...createForm.register('studentId')}
                  />
                  {createForm.formState.errors.studentId && (
                    <p className="text-xs text-destructive">
                      {createForm.formState.errors.studentId.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exam-reg-sks">UUID Versi SKS</Label>
                  <Input
                    id="exam-reg-sks"
                    placeholder="00000000-0000-4000-8000-000000004001"
                    className="font-mono text-xs"
                    {...createForm.register('sksVersionId')}
                  />
                  {createForm.formState.errors.sksVersionId && (
                    <p className="text-xs text-destructive">
                      {createForm.formState.errors.sksVersionId.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="exam-reg-scheduled">
                    Jadwal Ujian (WIB, opsional)
                  </Label>
                  <Input
                    id="exam-reg-scheduled"
                    type="datetime-local"
                    {...createForm.register('scheduledLocal')}
                  />
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" size="sm" disabled={isMutating}>
                  {isMutating ? (
                    <>
                      <Loader2
                        aria-hidden="true"
                        size={14}
                        className="animate-spin"
                      />
                      Menyimpan…
                    </>
                  ) : (
                    'Simpan Pendaftaran'
                  )}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isMutating}
                  onClick={() => setShowCreateForm(false)}
                >
                  Batal
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      {grading && (grading.result ? canCorrect : canUpdate) && (
        <Card className="border-primary/40">
          <CardHeader className="border-b border-border/70">
            <CardTitle className="text-base">
              {grading.result
                ? `Koreksi Nilai Ujian — ${grading.studentName}`
                : `Input Nilai Ujian — ${grading.studentName}`}
            </CardTitle>
            <CardDescription>
              {grading.sksName} · KKM{' '}
              {grading.result
                ? grading.result.passingGradeSnapshot
                : grading.passingGrade}{' '}
              {grading.result
                ? `· Percobaan ke-${grading.result.attemptNumber} · Revisi ${grading.result.revision}`
                : `· Revisi ${grading.revision}`}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            <form
              onSubmit={gradeForm.handleSubmit((v) => void handleGrade(v))}
              className="space-y-3"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="exam-grade-score">Nilai (0–100)</Label>
                  <Input
                    id="exam-grade-score"
                    type="number"
                    step="0.1"
                    min="0"
                    max="100"
                    {...gradeForm.register('score')}
                  />
                  {gradeForm.formState.errors.score && (
                    <p className="text-xs text-destructive">
                      {gradeForm.formState.errors.score.message}
                    </p>
                  )}
                </div>
                {grading.result && (
                  <div className="space-y-1">
                    <Label htmlFor="exam-grade-reason">
                      Alasan Koreksi (wajib)
                    </Label>
                    <Input
                      id="exam-grade-reason"
                      placeholder="Contoh: Koreksi rekap lembar jawaban"
                      {...gradeForm.register('reason')}
                    />
                    {gradeForm.formState.errors.reason && (
                      <p className="text-xs text-destructive">
                        {gradeForm.formState.errors.reason.message}
                      </p>
                    )}
                  </div>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" size="sm" disabled={isMutating}>
                  {grading.result ? 'Simpan Koreksi Nilai' : 'Simpan Nilai'}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isMutating}
                  onClick={() => setGrading(null)}
                >
                  Batal
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader className="border-b border-border/70">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <Award aria-hidden="true" size={16} className="text-primary" />
              Daftar Pendaftaran &amp; Nilai Ujian SKS
            </CardTitle>
            <CardDescription>
              Pendaftaran berstatus menunggu nilai tampil lebih dulu. Klik nama
              santri untuk melihat progres SKS lengkapnya.
            </CardDescription>
          </div>
          <CardAction className="flex items-center gap-2">
            {canCreate && (
              <Button
                type="button"
                size="sm"
                onClick={() => setShowCreateForm((v) => !v)}
              >
                <Plus aria-hidden="true" size={14} />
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
              <RefreshCw
                aria-hidden="true"
                size={14}
                className={status === 'loading' ? 'animate-spin' : undefined}
              />
              Muat Ulang
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          <div className="grid gap-3 rounded-xl border border-border/70 bg-muted/15 p-3 sm:grid-cols-4">
            <div className="space-y-1">
              <Label htmlFor="exam-filter-status" className="text-xs">
                Status Pendaftaran
              </Label>
              <Select
                value={draftStatus || ALL_VALUE}
                onValueChange={(v) =>
                  setDraftStatus(
                    v === ALL_VALUE ? '' : (v as ExamStatusFilter),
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
                onValueChange={(v) =>
                  setDraftSource(
                    v === ALL_VALUE ? '' : (v as ExamSourceFilter),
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
                Cari Santri / NIS / SKS
              </Label>
              <Input
                id="exam-filter-search"
                value={draftSearch}
                onChange={(e) => setDraftSearch(e.target.value)}
                placeholder="Nama santri, NIS, atau SKS…"
              />
            </div>
            <div className="flex items-end gap-2">
              <Button
                type="button"
                size="sm"
                className="flex-1"
                disabled={status === 'loading'}
                onClick={() =>
                  onApplyFilters(draftStatus, draftSource, draftSearch.trim())
                }
              >
                Terapkan
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={status === 'loading'}
                onClick={() => {
                  setDraftStatus('')
                  setDraftSource('')
                  setDraftSearch('')
                  onResetFilters()
                }}
              >
                <RotateCcw aria-hidden="true" size={14} />
              </Button>
            </div>
          </div>

          {status === 'loading' || status === 'idle' ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" size={16} className="animate-spin" />
              Memuat daftar ujian SKS…
            </div>
          ) : status === 'forbidden' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>
                Akses Ujian Ditolak{errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {errorMessage ??
                    'Halaman ini memerlukan permission academic.registration-test:view dalam cakupan asrama Anda.'}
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
                Gagal Memuat Daftar Ujian{errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  {errorMessage ??
                    'Terjadi gangguan saat memuat daftar pendaftaran ujian.'}
                </p>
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
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center">
              <p className="text-sm font-medium text-foreground">
                Belum ada pendaftaran ujian pada filter ini
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Santri</TableHead>
                    <TableHead>SKS &amp; Fan</TableHead>
                    <TableHead>Jadwal</TableHead>
                    <TableHead>Nilai &amp; Status</TableHead>
                    {(canUpdate || canCorrect) && (
                      <TableHead className="text-right">Aksi</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="text-xs">
                        <Link
                          to={`/students/${item.studentId}`}
                          className="font-semibold text-primary hover:underline"
                        >
                          {item.studentName}
                        </Link>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          NIS {item.studentNis} · {item.dormitoryName} (
                          {item.groupScope})
                        </p>
                      </TableCell>
                      <TableCell className="text-xs">
                        <p className="font-medium">{item.sksName}</p>
                        <p className="text-muted-foreground">
                          {item.trackName ?? 'Tanpa Fan'} · KKM{' '}
                          {item.result
                            ? item.result.passingGradeSnapshot
                            : item.passingGrade}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {formatJakartaDateTime(item.scheduledAt)}
                      </TableCell>
                      <TableCell className="text-xs">
                        <div className="flex flex-wrap items-center gap-1">
                          {item.source === 'LEGACY' && (
                            <Badge
                              variant="outline"
                              className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                            >
                              Migrasi Legacy
                            </Badge>
                          )}
                          {item.status === 'CANCELLED' ? (
                            <Badge variant="outline">Dibatalkan</Badge>
                          ) : item.result ? (
                            <>
                              <Badge
                                variant={
                                  item.result.passed ? 'outline' : 'destructive'
                                }
                                className={
                                  item.result.passed
                                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200'
                                    : undefined
                                }
                              >
                                {item.result.passed ? 'Lulus' : 'Belum Lulus'} ·{' '}
                                {item.result.score}
                              </Badge>
                              <span className="text-[11px] text-muted-foreground">
                                Percobaan #{item.result.attemptNumber}
                              </span>
                            </>
                          ) : (
                            <Badge
                              variant="outline"
                              className="border-sky-500/40 bg-sky-500/10 text-sky-900 dark:text-sky-200"
                            >
                              Menunggu Nilai
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      {(canUpdate || canCorrect) && (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            {canUpdate && item.status === 'PENDING' && (
                              <>
                                <Button
                                  type="button"
                                  size="xs"
                                  disabled={isMutating}
                                  onClick={() => openGradeForm(item)}
                                >
                                  Input Nilai
                                </Button>
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  disabled={isMutating}
                                  onClick={() => void handleCancel(item)}
                                >
                                  {busyId === item.id ? (
                                    <Loader2
                                      aria-hidden="true"
                                      size={12}
                                      className="animate-spin"
                                    />
                                  ) : (
                                    <XCircle aria-hidden="true" size={12} />
                                  )}
                                  Batal
                                </Button>
                              </>
                            )}
                            {canCorrect &&
                              item.status === 'COMPLETED' &&
                              item.result && (
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  disabled={isMutating}
                                  onClick={() => openGradeForm(item)}
                                >
                                  <Edit3 aria-hidden="true" size={12} />
                                  Koreksi Nilai
                                </Button>
                              )}
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>

        {pagination && pagination.total > 0 && (
          <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-3 text-xs text-muted-foreground">
            <span>
              Total {pagination.total} pendaftaran · Halaman {currentPage} dari{' '}
              {Math.max(totalPages, 1)}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={currentPage <= 1 || status === 'loading'}
                onClick={() => onPageChange(currentPage - 1)}
              >
                <ChevronLeft aria-hidden="true" size={14} />
                Sebelumnya
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={currentPage >= totalPages || status === 'loading'}
                onClick={() => onPageChange(currentPage + 1)}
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
