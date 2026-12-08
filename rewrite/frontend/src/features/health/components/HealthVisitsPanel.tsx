import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  BedDouble,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  HeartPulse,
  Loader2,
  LogIn,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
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
  correctHealthVisit,
  createHealthVisit,
  recordHealthVisitReturn,
  type HealthVisit,
} from '../api/health'
import type { HealthVisitListStatus } from '../hooks/use-health-visits'
import {
  correctHealthVisitFormSchema,
  createHealthVisitFormSchema,
  formatJakartaDateTime,
  isoToJakartaLocalInput,
  localInputToJakartaRfc3339,
  type CorrectHealthVisitFormValues,
  type CreateHealthVisitFormValues,
} from '../schemas/health-schemas'

const ALL_VALUE = '__all__'

export type HealthVisitStateFilter = '' | 'ACTIVE' | 'INPATIENT' | 'RETURNED'
export type HealthVisitSourceFilter = '' | 'OPERATIONAL' | 'LEGACY'

export interface HealthVisitsPanelProps {
  status: HealthVisitListStatus
  items: HealthVisit[]
  pagination: ApiPaginationMeta | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  canRecord: boolean
  canCorrect: boolean
  stateFilter: HealthVisitStateFilter
  sourceFilter: HealthVisitSourceFilter
  search: string
  onApplyFilters: (
    nextState: HealthVisitStateFilter,
    nextSource: HealthVisitSourceFilter,
    nextSearch: string,
  ) => void
  onResetFilters: () => void
  onPageChange: (page: number) => void
  onReload: () => Promise<void>
  onUnauthenticated: () => void
}

export function HealthVisitsPanel({
  status,
  items,
  pagination,
  requestId,
  errorCode,
  errorMessage,
  canRecord,
  canCorrect,
  stateFilter,
  sourceFilter,
  search,
  onApplyFilters,
  onResetFilters,
  onPageChange,
  onReload,
  onUnauthenticated,
}: HealthVisitsPanelProps) {
  const [draftState, setDraftState] =
    useState<HealthVisitStateFilter>(stateFilter)
  const [draftSource, setDraftSource] =
    useState<HealthVisitSourceFilter>(sourceFilter)
  const [draftSearch, setDraftSearch] = useState(search)
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [editing, setEditing] = useState<HealthVisit | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [isMutating, setIsMutating] = useState(false)
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error'
    title: string
    message: string
    requestId?: string | null
  } | null>(null)

  const createForm = useForm<CreateHealthVisitFormValues>({
    resolver: zodResolver(createHealthVisitFormSchema),
    defaultValues: {
      studentId: '',
      complaint: '',
      isInpatient: false,
      careNote: '',
    },
  })

  const correctForm = useForm<CorrectHealthVisitFormValues>({
    resolver: zodResolver(correctHealthVisitFormSchema),
    defaultValues: {
      arrivedLocal: '',
      returnedLocal: '',
      isInpatient: false,
      complaint: '',
      careNote: '',
      reason: '',
    },
  })

  const handleCreate = async (values: CreateHealthVisitFormValues) => {
    if (isMutating) return
    setIsMutating(true)
    setFeedback(null)
    try {
      const res = await createHealthVisit({
        studentId: values.studentId.trim(),
        complaint: values.complaint.trim(),
        isInpatient: values.isInpatient,
        careNote: values.careNote.trim() ? values.careNote.trim() : null,
      })
      setShowCreateForm(false)
      createForm.reset()
      setFeedback({
        kind: 'success',
        title: 'Kunjungan UKS Tercatat',
        message: `${res.data.studentName} (${res.data.studentNis}) tercatat masuk UKS. Pilihan awal absensi untuk slot yang bersinggungan akan mengikuti status Sakit tanpa menampilkan keluhan kepada pengajar.`,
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
          title: `Gagal Mencatat Kunjungan UKS (${error.code})`,
          message: error.message,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Mencatat Kunjungan UKS',
          message: 'Terjadi gangguan jaringan saat menyimpan kunjungan UKS.',
        })
      }
    } finally {
      setIsMutating(false)
    }
  }

  const handleReturn = async (item: HealthVisit) => {
    if (isMutating) return
    setIsMutating(true)
    setBusyId(item.id)
    setFeedback(null)
    try {
      const res = await recordHealthVisitReturn(item.id, {
        expectedRevision: item.revision,
      })
      setFeedback({
        kind: 'success',
        title: 'Kembali ke Kamar Tercatat',
        message: `${res.data.studentName} (${res.data.studentNis}) tercatat kembali ke kamar pada ${formatJakartaDateTime(res.data.returnedAt)}.`,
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
          title: `Gagal Mencatat Kembali (${error.code})`,
          message: error.message,
          requestId: error.requestId,
        })
        if (error.status === 409) await onReload()
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Mencatat Kembali',
          message: 'Terjadi gangguan jaringan saat menyimpan waktu kembali.',
        })
      }
    } finally {
      setIsMutating(false)
      setBusyId(null)
    }
  }

  const openCorrection = (item: HealthVisit) => {
    setEditing(item)
    setFeedback(null)
    correctForm.reset({
      arrivedLocal: isoToJakartaLocalInput(item.arrivedAt),
      returnedLocal: isoToJakartaLocalInput(item.returnedAt),
      isInpatient: item.isInpatient,
      complaint: item.complaint,
      careNote: item.careNote ?? '',
      reason: '',
    })
  }

  const handleCorrect = async (values: CorrectHealthVisitFormValues) => {
    if (!editing || isMutating) return
    setIsMutating(true)
    setFeedback(null)
    try {
      const arrivedAt = localInputToJakartaRfc3339(values.arrivedLocal)
      if (!arrivedAt) {
        setFeedback({
          kind: 'error',
          title: 'Waktu Masuk Tidak Valid',
          message: 'Waktu masuk UKS wajib diisi.',
        })
        return
      }
      const res = await correctHealthVisit(editing.id, {
        expectedRevision: editing.revision,
        arrivedAt,
        returnedAt: localInputToJakartaRfc3339(values.returnedLocal),
        isInpatient: values.isInpatient,
        complaint: values.complaint.trim(),
        careNote: values.careNote.trim() ? values.careNote.trim() : null,
        reason: values.reason.trim(),
      })
      setEditing(null)
      setFeedback({
        kind: 'success',
        title: 'Koreksi Kunjungan UKS Disimpan',
        message: `Kunjungan ${res.data.studentName} diperbarui ke revisi ${res.data.revision}. Absensi yang sudah tersimpan tidak berubah otomatis.`,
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
          title: `Gagal Menyimpan Koreksi (${error.code})`,
          message: error.message,
          requestId: error.requestId,
        })
        if (error.status === 409) {
          setEditing(null)
          await onReload()
        }
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Menyimpan Koreksi',
          message: 'Terjadi gangguan jaringan saat menyimpan koreksi UKS.',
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

      {showCreateForm && canRecord && (
        <Card className="border-primary/40">
          <CardHeader className="border-b border-border/70">
            <CardTitle className="text-base">
              Catat Kunjungan Masuk UKS
            </CardTitle>
            <CardDescription>
              Masukkan UUID santri aktif dalam cakupan asrama Anda. Keluhan dan
              catatan perawatan hanya terlihat oleh petugas UKS / admin berhak
              khusus.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            <form
              onSubmit={createForm.handleSubmit((v) => void handleCreate(v))}
              className="space-y-3"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="uks-create-student">UUID Santri Aktif</Label>
                  <Input
                    id="uks-create-student"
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
                  <Label htmlFor="uks-create-complaint">Keluhan (wajib)</Label>
                  <Input
                    id="uks-create-complaint"
                    placeholder="Contoh: Demam dan pusing sejak pagi"
                    {...createForm.register('complaint')}
                  />
                  {createForm.formState.errors.complaint && (
                    <p className="text-xs text-destructive">
                      {createForm.formState.errors.complaint.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="uks-create-note">
                    Catatan Perawatan (opsional)
                  </Label>
                  <Input
                    id="uks-create-note"
                    placeholder="Contoh: Kompres hangat & istirahat di UKS"
                    {...createForm.register('careNote')}
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                    <input
                      type="checkbox"
                      className="size-4 rounded border-border"
                      {...createForm.register('isInpatient')}
                    />
                    Rawat inap di UKS (lintas hari / menginap)
                  </label>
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
                    'Simpan Kunjungan UKS'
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

      {editing && canCorrect && (
        <Card className="border-primary/40">
          <CardHeader className="border-b border-border/70">
            <CardTitle className="text-base">
              Koreksi Kunjungan UKS — {editing.studentName}
            </CardTitle>
            <CardDescription>
              NIS {editing.studentNis} · {editing.dormitoryName} · Revisi{' '}
              {editing.revision}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            <form
              onSubmit={correctForm.handleSubmit((v) => void handleCorrect(v))}
              className="space-y-3"
            >
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1">
                  <Label htmlFor="uks-corr-arrived">
                    Waktu Masuk UKS (WIB)
                  </Label>
                  <Input
                    id="uks-corr-arrived"
                    type="datetime-local"
                    {...correctForm.register('arrivedLocal')}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="uks-corr-returned">
                    Waktu Kembali ke Kamar (WIB)
                  </Label>
                  <Input
                    id="uks-corr-returned"
                    type="datetime-local"
                    {...correctForm.register('returnedLocal')}
                  />
                </div>
                <div className="flex items-end pb-1">
                  <label className="flex cursor-pointer items-center gap-2 text-xs font-medium">
                    <input
                      type="checkbox"
                      className="size-4 rounded border-border"
                      {...correctForm.register('isInpatient')}
                    />
                    Rawat inap di UKS
                  </label>
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="uks-corr-complaint">Keluhan</Label>
                  <Input
                    id="uks-corr-complaint"
                    {...correctForm.register('complaint')}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="uks-corr-reason">
                    Alasan Koreksi (wajib)
                  </Label>
                  <Input
                    id="uks-corr-reason"
                    placeholder="Contoh: Koreksi jam kembali ke kamar dari buku UKS"
                    {...correctForm.register('reason')}
                  />
                  {correctForm.formState.errors.reason && (
                    <p className="text-xs text-destructive">
                      {correctForm.formState.errors.reason.message}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" size="sm" disabled={isMutating}>
                  Simpan Koreksi
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isMutating}
                  onClick={() => setEditing(null)}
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
              <HeartPulse
                aria-hidden="true"
                size={16}
                className="text-primary"
              />
              Daftar Kunjungan UKS
            </CardTitle>
            <CardDescription>
              Santri yang masih berada di UKS ditampilkan terlebih dahulu.
              Keluhan dan catatan perawatan bersifat terbatas.
            </CardDescription>
          </div>
          <CardAction className="flex items-center gap-2">
            {canRecord && (
              <Button
                type="button"
                size="sm"
                onClick={() => setShowCreateForm((v) => !v)}
              >
                <Plus aria-hidden="true" size={14} />
                Catat Masuk UKS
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
              <Label htmlFor="uks-filter-state" className="text-xs">
                Status Kunjungan
              </Label>
              <Select
                value={draftState || ALL_VALUE}
                onValueChange={(v) =>
                  setDraftState(
                    v === ALL_VALUE ? '' : (v as HealthVisitStateFilter),
                  )
                }
              >
                <SelectTrigger id="uks-filter-state" className="w-full">
                  <SelectValue placeholder="Semua status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>Semua status</SelectItem>
                  <SelectItem value="ACTIVE">Masih di UKS</SelectItem>
                  <SelectItem value="INPATIENT">Rawat Inap Aktif</SelectItem>
                  <SelectItem value="RETURNED">
                    Sudah Kembali ke Kamar
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="uks-filter-source" className="text-xs">
                Sumber Data
              </Label>
              <Select
                value={draftSource || ALL_VALUE}
                onValueChange={(v) =>
                  setDraftSource(
                    v === ALL_VALUE ? '' : (v as HealthVisitSourceFilter),
                  )
                }
              >
                <SelectTrigger id="uks-filter-source" className="w-full">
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
              <Label htmlFor="uks-filter-search" className="text-xs">
                Cari Nama / NIS Santri
              </Label>
              <Input
                id="uks-filter-search"
                value={draftSearch}
                onChange={(e) => setDraftSearch(e.target.value)}
                placeholder="Nama santri atau NIS…"
              />
            </div>
            <div className="flex items-end gap-2">
              <Button
                type="button"
                size="sm"
                className="flex-1"
                disabled={status === 'loading'}
                onClick={() =>
                  onApplyFilters(draftState, draftSource, draftSearch.trim())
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
                  setDraftState('')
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
              Memuat daftar kunjungan UKS…
            </div>
          ) : status === 'forbidden' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>
                Akses UKS Ditolak{errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {errorMessage ??
                    'Halaman ini memerlukan permission health.visit:view dalam cakupan asrama Anda.'}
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
                Gagal Memuat Kunjungan UKS{errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  {errorMessage ??
                    'Terjadi gangguan saat memuat daftar kunjungan UKS.'}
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
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center">
              <p className="text-sm font-medium text-foreground">
                Belum ada kunjungan UKS pada filter ini
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Santri</TableHead>
                    <TableHead>Keluhan &amp; Catatan UKS</TableHead>
                    <TableHead>Masuk / Kembali ke Kamar</TableHead>
                    <TableHead>Status</TableHead>
                    {(canRecord || canCorrect) && (
                      <TableHead className="text-right">Aksi</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="text-xs">
                        <p className="font-semibold">{item.studentName}</p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          NIS {item.studentNis} · {item.dormitoryName} (
                          {item.groupScope})
                        </p>
                      </TableCell>
                      <TableCell className="max-w-xs text-xs">
                        <p className="font-medium">{item.complaint}</p>
                        {item.careNote && (
                          <p className="text-muted-foreground">
                            {item.careNote}
                          </p>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        <p>Masuk: {formatJakartaDateTime(item.arrivedAt)}</p>
                        {item.returnedAt && (
                          <p className="text-foreground">
                            Kembali: {formatJakartaDateTime(item.returnedAt)}
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap gap-1">
                          {item.source === 'LEGACY' && (
                            <Badge
                              variant="outline"
                              className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                            >
                              Migrasi Legacy
                            </Badge>
                          )}
                          {item.isInpatient && (
                            <Badge
                              variant="outline"
                              className="gap-1 border-violet-500/40 bg-violet-500/10 text-violet-900 dark:text-violet-200"
                            >
                              <BedDouble aria-hidden="true" size={11} />
                              Rawat Inap
                            </Badge>
                          )}
                          {item.returnedAt ? (
                            <Badge
                              variant="outline"
                              className="border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
                            >
                              Sudah Kembali
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="border-rose-500/40 bg-rose-500/10 text-rose-900 dark:text-rose-200"
                            >
                              Masih di UKS
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      {(canRecord || canCorrect) && (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1">
                            {canRecord && !item.returnedAt && (
                              <Button
                                type="button"
                                size="xs"
                                disabled={isMutating}
                                onClick={() => void handleReturn(item)}
                              >
                                {busyId === item.id ? (
                                  <Loader2
                                    aria-hidden="true"
                                    size={12}
                                    className="animate-spin"
                                  />
                                ) : (
                                  <LogIn aria-hidden="true" size={12} />
                                )}
                                Catat Kembali
                              </Button>
                            )}
                            {canCorrect && (
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                disabled={isMutating}
                                onClick={() => openCorrection(item)}
                              >
                                <Edit3 aria-hidden="true" size={12} />
                                Koreksi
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
              Total {pagination.total} kunjungan · Halaman {currentPage} dari{' '}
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
