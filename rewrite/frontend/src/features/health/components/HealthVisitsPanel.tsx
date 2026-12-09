import { zodResolver } from '@hookform/resolvers/zod'
import {
  BedDouble,
  Edit3,
  HeartPulse,
  Loader2,
  LogIn,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react'
import { useCallback, useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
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
import { Checkbox } from '@/components/ui/checkbox'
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
  correctHealthVisit,
  createHealthVisit,
  lookupHealthStudents,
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

function renderStatusBadges(item: HealthVisit) {
  return (
    <div className="flex flex-wrap items-center gap-1">
      {item.returnedAt ? (
        <Badge
          variant="outline"
          className="text-emerald-700 dark:text-emerald-300"
        >
          Sudah Kembali
        </Badge>
      ) : (
        <Badge
          variant="secondary"
          className="gap-1 bg-rose-500/15 text-rose-800 dark:text-rose-300"
        >
          <HeartPulse aria-hidden="true" className="size-3" />
          Masih di UKS
        </Badge>
      )}
      {item.isInpatient && (
        <Badge
          variant="secondary"
          className="gap-1 bg-amber-500/15 text-amber-800 dark:text-amber-300"
        >
          <BedDouble aria-hidden="true" className="size-3" />
          Rawat Inap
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
  const [showCreateDialog, setShowCreateDialog] = useState(false)
  const [selectedStudent, setSelectedStudent] =
    useState<AsyncComboboxOption | null>(null)
  const [editing, setEditing] = useState<HealthVisit | null>(null)
  const [confirmReturnTarget, setConfirmReturnTarget] =
    useState<HealthVisit | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [isMutating, setIsMutating] = useState(false)
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)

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

  const loadStudentOptions = useCallback(
    async (query: string): Promise<AsyncComboboxOption[]> => {
      try {
        const list = await lookupHealthStudents(query)
        return list.map((s) => ({
          value: s.id,
          label: `${s.name} (${s.nis})`,
          description: [
            s.dormitoryName,
            s.className,
            s.hasActiveHealthVisit ? 'Masih di UKS' : null,
          ]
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

  const openCreateDialog = () => {
    setFeedback(null)
    setSelectedStudent(null)
    createForm.reset({
      studentId: '',
      complaint: '',
      isInpatient: false,
      careNote: '',
    })
    setShowCreateDialog(true)
  }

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
      setShowCreateDialog(false)
      setSelectedStudent(null)
      createForm.reset()
      const msg = `${res.data.studentName} (${res.data.studentNis}) tercatat masuk UKS.`
      toast.success('Kunjungan UKS Tercatat', { description: msg })
      setFeedback({
        kind: 'success',
        title: 'Kunjungan UKS Tercatat',
        message: `${msg} Pilihan awal absensi untuk slot yang bersinggungan akan mengikuti status Sakit tanpa menampilkan keluhan kepada pengajar.`,
        requestId: res.meta.requestId,
      })
      await onReload()
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        toast.error('Gagal Mencatat Kunjungan UKS', {
          description: error.message,
        })
        setFeedback({
          kind: 'error',
          title: 'Gagal Mencatat Kunjungan UKS',
          code: error.code,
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

  const handleConfirmReturn = async () => {
    if (!confirmReturnTarget || isMutating) return
    const item = confirmReturnTarget
    setIsMutating(true)
    setBusyId(item.id)
    setFeedback(null)
    try {
      const res = await recordHealthVisitReturn(item.id, {
        expectedRevision: item.revision,
      })
      setConfirmReturnTarget(null)
      const msg = `${res.data.studentName} (${res.data.studentNis}) tercatat kembali ke kamar pada ${formatJakartaDateTime(res.data.returnedAt)}.`
      toast.success('Kembali ke Kamar Tercatat', { description: msg })
      setFeedback({
        kind: 'success',
        title: 'Kembali ke Kamar Tercatat',
        message: msg,
        requestId: res.meta.requestId,
      })
      await onReload()
    } catch (error) {
      setConfirmReturnTarget(null)
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        toast.error('Gagal Mencatat Kembali', { description: error.message })
        setFeedback({
          kind: 'error',
          title: 'Gagal Mencatat Kembali',
          code: error.code,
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
      const returnedAt = values.returnedLocal.trim()
        ? localInputToJakartaRfc3339(values.returnedLocal)
        : null
      if (values.returnedLocal.trim() && !returnedAt) {
        setFeedback({
          kind: 'error',
          title: 'Waktu Kembali Tidak Valid',
          message: 'Format waktu kembali ke kamar tidak valid.',
        })
        return
      }
      const res = await correctHealthVisit(editing.id, {
        expectedRevision: editing.revision,
        arrivedAt,
        returnedAt,
        isInpatient: values.isInpatient,
        complaint: values.complaint.trim(),
        careNote: values.careNote.trim() ? values.careNote.trim() : null,
        reason: values.reason.trim(),
      })
      setEditing(null)
      const msg = `Kunjungan UKS ${res.data.studentName} diperbarui (revisi ${res.data.revision}).`
      toast.success('Koreksi UKS Tersimpan', { description: msg })
      setFeedback({
        kind: 'success',
        title: 'Koreksi Kunjungan UKS Tersimpan',
        message: `${msg} Absensi yang sudah tersimpan tidak diubah otomatis.`,
        requestId: res.meta.requestId,
      })
      await onReload()
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        toast.error('Gagal Mengoreksi Kunjungan UKS', {
          description: error.message,
        })
        setFeedback({
          kind: 'error',
          title: 'Gagal Mengoreksi Kunjungan UKS',
          code: error.code,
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
          title: 'Gagal Mengoreksi Kunjungan UKS',
          message: 'Terjadi gangguan jaringan saat menyimpan koreksi.',
        })
      }
    } finally {
      setIsMutating(false)
    }
  }

  const handleFilterSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    onApplyFilters(draftState, draftSource, draftSearch.trim())
  }

  return (
    <div className="space-y-4">
      <FeedbackAlert feedback={feedback} onDismiss={() => setFeedback(null)} />

      {/* Dialog Catat Masuk UKS */}
      <Dialog
        open={showCreateDialog}
        onOpenChange={(nextOpen) => {
          if (!isMutating) setShowCreateDialog(nextOpen)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Catat Kunjungan Masuk UKS</DialogTitle>
            <DialogDescription>
              Cari nama atau NIS santri aktif dalam cakupan Anda. Keluhan hanya
              dapat dilihat petugas UKS / admin berhak khusus.
            </DialogDescription>
          </DialogHeader>

          <form
            className="space-y-4"
            onSubmit={createForm.handleSubmit(handleCreate)}
          >
            <div className="space-y-1.5">
              <Label htmlFor="uks-create-student">Cari Santri Aktif</Label>
              <AsyncCombobox
                id="uks-create-student"
                value={selectedStudent?.value ?? ''}
                selectedOption={selectedStudent}
                loadOptions={loadStudentOptions}
                placeholder="Ketik nama atau NIS santri..."
                emptyMessage="Santri aktif tidak ditemukan dalam cakupan Anda."
                disabled={isMutating}
                invalid={Boolean(createForm.formState.errors.studentId)}
                onSelect={(option) => {
                  setSelectedStudent(option)
                  createForm.setValue('studentId', option?.value ?? '', {
                    shouldValidate: true,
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
              <Label htmlFor="uks-create-complaint">Keluhan (wajib)</Label>
              <Textarea
                id="uks-create-complaint"
                rows={2}
                placeholder="Contoh: Demam dan pusing sejak pagi"
                disabled={isMutating}
                {...createForm.register('complaint')}
              />
              {createForm.formState.errors.complaint && (
                <p className="text-xs text-destructive">
                  {createForm.formState.errors.complaint.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="uks-create-care">
                Catatan Perawatan (opsional)
              </Label>
              <Textarea
                id="uks-create-care"
                rows={2}
                placeholder="Contoh: Kompres hangat dan observasi"
                disabled={isMutating}
                {...createForm.register('careNote')}
              />
            </div>

            <Controller
              control={createForm.control}
              name="isInpatient"
              render={({ field }) => (
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="uks-create-inpatient"
                    checked={field.value}
                    disabled={isMutating}
                    onCheckedChange={(checked) => field.onChange(checked)}
                  />
                  <Label
                    htmlFor="uks-create-inpatient"
                    className="cursor-pointer font-normal"
                  >
                    Rawat inap di UKS (mencakup slot pelajaran lintas hari)
                  </Label>
                </div>
              )}
            />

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
                Simpan Kunjungan UKS
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Koreksi Kunjungan UKS */}
      <Dialog
        open={Boolean(editing)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !isMutating) setEditing(null)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Koreksi Kunjungan UKS: {editing?.studentName} (
              {editing?.studentNis})
            </DialogTitle>
            <DialogDescription>
              Memerlukan alasan koreksi wajib. Perubahan waktu tidak mengubah
              absensi tersimpan secara otomatis.
            </DialogDescription>
          </DialogHeader>

          <form
            className="space-y-4"
            onSubmit={correctForm.handleSubmit(handleCorrect)}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="uks-corr-arrived">Waktu Masuk UKS (WIB)</Label>
                <Input
                  id="uks-corr-arrived"
                  type="datetime-local"
                  disabled={isMutating}
                  {...correctForm.register('arrivedLocal')}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="uks-corr-returned">
                  Waktu Kembali ke Kamar (WIB)
                </Label>
                <Input
                  id="uks-corr-returned"
                  type="datetime-local"
                  disabled={isMutating}
                  {...correctForm.register('returnedLocal')}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="uks-corr-complaint">Keluhan (wajib)</Label>
              <Textarea
                id="uks-corr-complaint"
                rows={2}
                disabled={isMutating}
                {...correctForm.register('complaint')}
              />
              {correctForm.formState.errors.complaint && (
                <p className="text-xs text-destructive">
                  {correctForm.formState.errors.complaint.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="uks-corr-care">
                Catatan Perawatan (opsional)
              </Label>
              <Textarea
                id="uks-corr-care"
                rows={2}
                placeholder="Catatan tindakan atau obat yang diberikan"
                disabled={isMutating}
                {...correctForm.register('careNote')}
              />
            </div>

            <Controller
              control={correctForm.control}
              name="isInpatient"
              render={({ field }) => (
                <div className="flex items-center gap-2">
                  <Checkbox
                    id="uks-corr-inpatient"
                    checked={field.value}
                    disabled={isMutating}
                    onCheckedChange={(checked) => field.onChange(checked)}
                  />
                  <Label
                    htmlFor="uks-corr-inpatient"
                    className="cursor-pointer font-normal"
                  >
                    Status Rawat Inap
                  </Label>
                </div>
              )}
            />

            <div className="space-y-1.5">
              <Label htmlFor="uks-corr-reason">Alasan Koreksi (wajib)</Label>
              <Textarea
                id="uks-corr-reason"
                rows={2}
                placeholder="Contoh: Koreksi jam kembali ke kamar"
                disabled={isMutating}
                {...correctForm.register('reason')}
              />
              {correctForm.formState.errors.reason && (
                <p className="text-xs text-destructive">
                  {correctForm.formState.errors.reason.message}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isMutating}
                onClick={() => setEditing(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={isMutating}>
                {isMutating && (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                )}
                Simpan Koreksi
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Konfirmasi Kembali ke Kamar */}
      <ConfirmDialog
        open={Boolean(confirmReturnTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !busyId) setConfirmReturnTarget(null)
        }}
        title="Konfirmasi Kembali ke Kamar"
        description={
          confirmReturnTarget
            ? `Catat ${confirmReturnTarget.studentName} (${confirmReturnTarget.studentNis}) telah selesai di UKS dan kembali ke kamar sekarang?`
            : ''
        }
        confirmLabel="Ya, Catat Kembali"
        isPending={Boolean(busyId)}
        onConfirm={handleConfirmReturn}
      />

      <Card>
        <CardHeader>
          <div>
            <CardTitle className="text-base">
              Daftar Kunjungan UKS &amp; Rawat Inap
            </CardTitle>
            <CardDescription>
              Santri yang masih di UKS ditampilkan paling atas. Mencakup
              kunjungan operasional dan hasil migrasi izin kesehatan legacy.
            </CardDescription>
          </div>
          <CardAction>
            <div className="flex flex-wrap items-center gap-2">
              {canRecord && (
                <Button type="button" size="sm" onClick={openCreateDialog}>
                  <Plus aria-hidden="true" className="size-4" />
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
              <Label htmlFor="uks-filter-state" className="text-xs">
                Status
              </Label>
              <Select
                value={draftState || ALL_VALUE}
                onValueChange={(val) =>
                  setDraftState(
                    val === ALL_VALUE ? '' : (val as HealthVisitStateFilter),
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
                  <SelectItem value="RETURNED">Sudah Kembali</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="uks-filter-source" className="text-xs">
                Sumber Data
              </Label>
              <Select
                value={draftSource || ALL_VALUE}
                onValueChange={(val) =>
                  setDraftSource(
                    val === ALL_VALUE ? '' : (val as HealthVisitSourceFilter),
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
                placeholder="Nama atau NIS santri..."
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
                  setDraftState('')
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
              <span>Memuat daftar kunjungan UKS...</span>
            </div>
          ) : status === 'forbidden' ? (
            <Alert variant="destructive">
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>Akses UKS Ditolak</AlertTitle>
              <AlertDescription>
                {errorMessage ??
                  'Akun Anda tidak memiliki izin melihat catatan kesehatan UKS.'}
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
              Tidak ada catatan kunjungan UKS pada filter saat ini.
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
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-foreground">
                          {item.studentName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {item.studentNis} · {item.dormitoryName}
                        </p>
                      </div>
                    </div>

                    {renderStatusBadges(item)}

                    <div className="space-y-1 text-xs">
                      <p className="font-medium text-foreground">
                        {item.complaint}
                      </p>
                      {item.careNote && (
                        <p className="text-muted-foreground">{item.careNote}</p>
                      )}
                      <p className="text-muted-foreground">
                        Masuk: {formatJakartaDateTime(item.arrivedAt)}
                      </p>
                      {item.returnedAt && (
                        <p className="text-emerald-700 dark:text-emerald-300">
                          Kembali: {formatJakartaDateTime(item.returnedAt)}
                        </p>
                      )}
                    </div>

                    {(canRecord && !item.returnedAt) || canCorrect ? (
                      <div className="flex flex-wrap gap-2 border-t pt-2.5">
                        {canRecord && !item.returnedAt && (
                          <Button
                            type="button"
                            size="sm"
                            className="flex-1"
                            disabled={busyId === item.id || isMutating}
                            onClick={() => setConfirmReturnTarget(item)}
                          >
                            <LogIn aria-hidden="true" className="size-3.5" />
                            Catat Kembali
                          </Button>
                        )}
                        {canCorrect && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isMutating}
                            onClick={() => openCorrection(item)}
                          >
                            <Edit3 aria-hidden="true" className="size-3.5" />
                            Koreksi
                          </Button>
                        )}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>

              {/* Tampilan Tabel Desktop */}
              <div className="hidden rounded-lg border md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Santri</TableHead>
                      <TableHead>Keluhan &amp; Perawatan</TableHead>
                      <TableHead>Waktu Masuk / Kembali</TableHead>
                      <TableHead>Status</TableHead>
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
                        <TableCell className="max-w-xs">
                          <div className="text-sm font-medium">
                            {item.complaint}
                          </div>
                          {item.careNote && (
                            <div className="text-xs text-muted-foreground">
                              {item.careNote}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          <div>
                            <span className="text-muted-foreground">
                              Masuk:{' '}
                            </span>
                            {formatJakartaDateTime(item.arrivedAt)}
                          </div>
                          {item.returnedAt && (
                            <div>
                              <span className="text-muted-foreground">
                                Kembali:{' '}
                              </span>
                              {formatJakartaDateTime(item.returnedAt)}
                            </div>
                          )}
                        </TableCell>
                        <TableCell>{renderStatusBadges(item)}</TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            {canRecord && !item.returnedAt && (
                              <Button
                                type="button"
                                size="xs"
                                disabled={busyId === item.id || isMutating}
                                onClick={() => setConfirmReturnTarget(item)}
                              >
                                <LogIn aria-hidden="true" className="size-3" />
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
                                <Edit3 aria-hidden="true" className="size-3" />
                                Koreksi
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
              itemLabel="kunjungan"
              disabled={status === 'loading'}
              onPageChange={onPageChange}
            />
          )}
        </CardContent>
      </Card>
    </div>
  )
}
