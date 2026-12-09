import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertTriangle,
  CalendarClock,
  Edit3,
  Loader2,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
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
  correctSecurityGatePass,
  extendSecurityGatePass,
  lookupSecurityStudents,
  recordSecurityDeparture,
  recordSecurityReturn,
  type SecurityGatePass,
} from '../api/security'
import type { GatePassListStatus } from '../hooks/use-gate-passes'
import {
  correctGatePassFormSchema,
  extendGatePassFormSchema,
  formatJakartaDateTime,
  isoToJakartaLocalInput,
  localInputToJakartaRfc3339,
  recordDepartureFormSchema,
  type CorrectGatePassFormValues,
  type ExtendGatePassFormValues,
  type RecordDepartureFormValues,
} from '../schemas/security-schemas'

const ALL_VALUE = '__all__'

export type GatePassStateFilter = '' | 'OUT' | 'RETURNED' | 'OVERDUE'
export type GatePassSourceFilter = '' | 'OPERATIONAL' | 'LEGACY'

export interface GatePassListPanelProps {
  status: GatePassListStatus
  items: SecurityGatePass[]
  pagination: ApiPaginationMeta | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  canRecord: boolean
  canCorrect: boolean
  stateFilter: GatePassStateFilter
  sourceFilter: GatePassSourceFilter
  search: string
  onApplyFilters: (
    nextState: GatePassStateFilter,
    nextSource: GatePassSourceFilter,
    nextSearch: string,
  ) => void
  onResetFilters: () => void
  onPageChange: (page: number) => void
  onReload: () => Promise<void>
  onUnauthenticated: () => void
}

function renderStatusBadge(pass: SecurityGatePass) {
  if (pass.returnedAt) {
    return (
      <Badge variant="outline" className="text-emerald-700 dark:text-emerald-300">
        Sudah Kembali
      </Badge>
    )
  }
  if (pass.isOverdue) {
    return (
      <Badge variant="destructive" className="gap-1">
        <AlertTriangle aria-hidden="true" className="size-3" />
        Terlambat Kembali
      </Badge>
    )
  }
  return (
    <Badge
      variant="secondary"
      className="gap-1 bg-amber-500/15 text-amber-800 dark:text-amber-300"
    >
      <LogOut aria-hidden="true" className="size-3" />
      Sedang di Luar
    </Badge>
  )
}

export function GatePassListPanel({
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
}: GatePassListPanelProps) {
  const [draftState, setDraftState] =
    useState<GatePassStateFilter>(stateFilter)
  const [draftSource, setDraftSource] =
    useState<GatePassSourceFilter>(sourceFilter)
  const [draftSearch, setDraftSearch] = useState(search)
  const [showDepartDialog, setShowDepartDialog] = useState(false)
  const [selectedStudent, setSelectedStudent] =
    useState<AsyncComboboxOption | null>(null)
  const [editing, setEditing] = useState<SecurityGatePass | null>(null)
  const [extending, setExtending] = useState<SecurityGatePass | null>(null)
  const [confirmReturnTarget, setConfirmReturnTarget] =
    useState<SecurityGatePass | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [isMutating, setIsMutating] = useState(false)
  const [feedback, setFeedback] = useState<FeedbackMessage | null>(null)

  const departForm = useForm<RecordDepartureFormValues>({
    resolver: zodResolver(recordDepartureFormSchema),
    defaultValues: {
      studentId: '',
      destination: '',
      expectedReturnLocal: '',
      note: '',
    },
  })

  const extendForm = useForm<ExtendGatePassFormValues>({
    resolver: zodResolver(extendGatePassFormSchema),
    defaultValues: {
      expectedReturnLocal: '',
      reason: '',
    },
  })

  const correctForm = useForm<CorrectGatePassFormValues>({
    resolver: zodResolver(correctGatePassFormSchema),
    defaultValues: {
      departedLocal: '',
      expectedReturnLocal: '',
      returnedLocal: '',
      destination: '',
      note: '',
      reason: '',
    },
  })

  const loadStudentOptions = useCallback(
    async (query: string): Promise<AsyncComboboxOption[]> => {
      try {
        const list = await lookupSecurityStudents(query)
        return list.map((s) => ({
          value: s.id,
          label: `${s.name} (${s.nis})`,
          description: [
            s.dormitoryName,
            s.className,
            s.hasActiveGatePass ? 'Sedang di luar' : null,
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

  const openDepartDialog = () => {
    setFeedback(null)
    setSelectedStudent(null)
    departForm.reset({
      studentId: '',
      destination: '',
      expectedReturnLocal: '',
      note: '',
    })
    setShowDepartDialog(true)
  }

  const handleDepart = async (values: RecordDepartureFormValues) => {
    if (isMutating) return
    setIsMutating(true)
    setFeedback(null)
    try {
      const expectedReturnAt = localInputToJakartaRfc3339(
        values.expectedReturnLocal,
      )
      const res = await recordSecurityDeparture({
        studentId: values.studentId.trim(),
        destination: values.destination.trim(),
        expectedReturnAt,
        note: values.note.trim() ? values.note.trim() : null,
      })
      setShowDepartDialog(false)
      setSelectedStudent(null)
      departForm.reset()
      const msg = `${res.data.studentName} (${res.data.studentNis}) tercatat keluar menuju "${res.data.destination}".`
      toast.success('Santri Keluar Tercatat', { description: msg })
      setFeedback({
        kind: 'success',
        title: 'Santri Keluar Tercatat',
        message: `${msg} Pilihan awal absensi akan mengikuti izin selama periode keluar.`,
        requestId: res.meta.requestId || null,
      })
      await onReload()
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        toast.error('Gagal Mencatat Santri Keluar', {
          description: error.message,
        })
        setFeedback({
          kind: 'error',
          title: 'Gagal Mencatat Santri Keluar',
          message: error.message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Mencatat Santri Keluar',
          message: 'Terjadi gangguan jaringan saat menghubungi server.',
        })
      }
    } finally {
      setIsMutating(false)
    }
  }

  const handleConfirmReturn = async () => {
    if (!confirmReturnTarget || busyId || isMutating) return
    const pass = confirmReturnTarget
    setBusyId(pass.id)
    setFeedback(null)
    try {
      const res = await recordSecurityReturn(pass.id, {
        expectedRevision: pass.revision,
      })
      setConfirmReturnTarget(null)
      const msg = `${res.data.studentName} tercatat kembali pada ${formatJakartaDateTime(res.data.returnedAt)}.`
      toast.success('Santri Kembali Tercatat', { description: msg })
      setFeedback({
        kind: 'success',
        title: 'Santri Kembali Tercatat',
        message: msg,
        requestId: res.meta.requestId || null,
      })
      await onReload()
    } catch (error) {
      setConfirmReturnTarget(null)
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        toast.error('Gagal Mencatat Kembalinya Santri', {
          description: error.message,
        })
        setFeedback({
          kind: 'error',
          title: 'Gagal Mencatat Kembalinya Santri',
          message: error.message,
          code: error.code,
          requestId: error.requestId,
        })
        if (error.status === 409) await onReload()
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Mencatat Kembalinya Santri',
          message: 'Terjadi gangguan jaringan saat menghubungi server.',
        })
      }
    } finally {
      setBusyId(null)
    }
  }

  const openExtend = (pass: SecurityGatePass) => {
    setExtending(pass)
    setFeedback(null)
    extendForm.reset({
      expectedReturnLocal: isoToJakartaLocalInput(pass.expectedReturnAt),
      reason: '',
    })
  }

  const handleExtend = async (values: ExtendGatePassFormValues) => {
    if (!extending || isMutating) return
    const expectedReturnAt = localInputToJakartaRfc3339(
      values.expectedReturnLocal,
    )
    if (!expectedReturnAt) {
      setFeedback({
        kind: 'error',
        title: 'Format Waktu Tidak Valid',
        message: 'Periksa format rencana kembali baru.',
      })
      return
    }
    setIsMutating(true)
    setFeedback(null)
    try {
      const res = await extendSecurityGatePass(extending.id, {
        expectedRevision: extending.revision,
        expectedReturnAt,
        reason: values.reason.trim() ? values.reason.trim() : null,
      })
      setExtending(null)
      const msg = `Rencana kembali ${res.data.studentName} diperbarui menjadi ${formatJakartaDateTime(res.data.expectedReturnAt)}.`
      toast.success('Rencana Kembali Diperbarui', { description: msg })
      setFeedback({
        kind: 'success',
        title: 'Rencana Kembali Diperbarui',
        message: msg,
        requestId: res.meta.requestId || null,
      })
      await onReload()
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        toast.error('Gagal Memperpanjang Rencana Kembali', {
          description: error.message,
        })
        setFeedback({
          kind: 'error',
          title: 'Gagal Memperpanjang Rencana Kembali',
          message: error.message,
          code: error.code,
          requestId: error.requestId,
        })
        if (error.status === 409) {
          setExtending(null)
          await onReload()
        }
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Memperpanjang Rencana Kembali',
          message: 'Terjadi gangguan jaringan saat menghubungi server.',
        })
      }
    } finally {
      setIsMutating(false)
    }
  }

  const openCorrection = (pass: SecurityGatePass) => {
    setEditing(pass)
    setFeedback(null)
    correctForm.reset({
      departedLocal: isoToJakartaLocalInput(pass.departedAt),
      expectedReturnLocal: isoToJakartaLocalInput(pass.expectedReturnAt),
      returnedLocal: isoToJakartaLocalInput(pass.returnedAt),
      destination: pass.destination,
      note: pass.note ?? '',
      reason: '',
    })
  }

  const handleCorrect = async (values: CorrectGatePassFormValues) => {
    if (!editing || isMutating) return
    const departedAt = localInputToJakartaRfc3339(values.departedLocal)
    if (!departedAt) {
      setFeedback({
        kind: 'error',
        title: 'Format Waktu Tidak Valid',
        message: 'Periksa format waktu keluar.',
      })
      return
    }
    setIsMutating(true)
    setFeedback(null)
    try {
      const res = await correctSecurityGatePass(editing.id, {
        expectedRevision: editing.revision,
        departedAt,
        expectedReturnAt: localInputToJakartaRfc3339(
          values.expectedReturnLocal,
        ),
        returnedAt: localInputToJakartaRfc3339(values.returnedLocal),
        destination: values.destination.trim(),
        note: values.note.trim() ? values.note.trim() : null,
        reason: values.reason.trim(),
      })
      setEditing(null)
      const msg = `Koreksi catatan keamanan ${res.data.studentName} tersimpan (revisi ${res.data.revision}).`
      toast.success('Koreksi Tersimpan', { description: msg })
      setFeedback({
        kind: 'success',
        title: 'Koreksi Catatan Keamanan Tersimpan',
        message: `${msg} Absensi yang sudah tersimpan tidak berubah otomatis.`,
        requestId: res.meta.requestId || null,
      })
      await onReload()
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        toast.error('Gagal Menyimpan Koreksi', { description: error.message })
        setFeedback({
          kind: 'error',
          title: 'Gagal Menyimpan Koreksi',
          message: error.message,
          code: error.code,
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
          message: 'Terjadi gangguan jaringan saat menghubungi server.',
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

      {/* Dialog Catat Santri Keluar */}
      <Dialog
        open={showDepartDialog}
        onOpenChange={(nextOpen) => {
          if (!isMutating) setShowDepartDialog(nextOpen)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Catat Izin Keluar / Pulang</DialogTitle>
            <DialogDescription>
              Cari nama atau NIS santri aktif dalam cakupan Anda. Mencakup izin
              keluar sementara maupun pulang ke rumah; waktu berangkat dicatat
              otomatis sesuai jam server saat disimpan.
            </DialogDescription>
          </DialogHeader>

          <form
            className="space-y-4"
            onSubmit={departForm.handleSubmit(handleDepart)}
          >
            <div className="space-y-1.5">
              <Label htmlFor="sec-depart-student">Cari Santri Aktif</Label>
              <AsyncCombobox
                id="sec-depart-student"
                value={selectedStudent?.value ?? ''}
                selectedOption={selectedStudent}
                loadOptions={loadStudentOptions}
                placeholder="Ketik nama atau NIS santri..."
                emptyMessage="Santri aktif tidak ditemukan dalam cakupan Anda."
                disabled={isMutating}
                invalid={Boolean(departForm.formState.errors.studentId)}
                onSelect={(option) => {
                  setSelectedStudent(option)
                  departForm.setValue('studentId', option?.value ?? '', {
                    shouldValidate: true,
                  })
                }}
              />
              {departForm.formState.errors.studentId && (
                <p className="text-xs text-destructive">
                  {departForm.formState.errors.studentId.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sec-depart-dest">Tujuan Keluar / Pulang</Label>
              <Input
                id="sec-depart-dest"
                placeholder="Contoh: Klinik, Pulang ke rumah keperluan keluarga"
                disabled={isMutating}
                {...departForm.register('destination')}
              />
              {departForm.formState.errors.destination && (
                <p className="text-xs text-destructive">
                  {departForm.formState.errors.destination.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sec-depart-exp">
                Rencana Kembali (WIB, opsional)
              </Label>
              <Input
                id="sec-depart-exp"
                type="datetime-local"
                disabled={isMutating}
                {...departForm.register('expectedReturnLocal')}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sec-depart-note">Catatan (opsional)</Label>
              <Textarea
                id="sec-depart-note"
                rows={2}
                placeholder="Contoh: Diantar wali santri"
                disabled={isMutating}
                {...departForm.register('note')}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isMutating}
                onClick={() => setShowDepartDialog(false)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={isMutating}>
                {isMutating && (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                )}
                Simpan Catatan Izin
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Perpanjang Rencana Kembali */}
      <Dialog
        open={Boolean(extending)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !isMutating) setExtending(null)
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>
              Perpanjang Rencana Kembali: {extending?.studentName} (
              {extending?.studentNis})
            </DialogTitle>
            <DialogDescription>
              {extending?.expectedReturnAt
                ? `Rencana kembali saat ini: ${formatJakartaDateTime(extending.expectedReturnAt)}. Masukkan waktu rencana kembali yang lebih akhir.`
                : 'Belum ada rencana kembali tercatat. Tetapkan rencana kembali santri ke pondok.'}
            </DialogDescription>
          </DialogHeader>

          <form
            className="space-y-4"
            onSubmit={extendForm.handleSubmit(handleExtend)}
          >
            <div className="space-y-1.5">
              <Label htmlFor="sec-ext-exp">Rencana Kembali Baru (WIB)</Label>
              <Input
                id="sec-ext-exp"
                type="datetime-local"
                disabled={isMutating}
                {...extendForm.register('expectedReturnLocal')}
              />
              {extendForm.formState.errors.expectedReturnLocal && (
                <p className="text-xs text-destructive">
                  {extendForm.formState.errors.expectedReturnLocal.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sec-ext-reason">
                Alasan Perpanjangan (opsional)
              </Label>
              <Textarea
                id="sec-ext-reason"
                rows={2}
                placeholder="Contoh: Wali mengabari perpanjangan pulang 2 hari"
                disabled={isMutating}
                {...extendForm.register('reason')}
              />
              {extendForm.formState.errors.reason && (
                <p className="text-xs text-destructive">
                  {extendForm.formState.errors.reason.message}
                </p>
              )}
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isMutating}
                onClick={() => setExtending(null)}
              >
                Batal
              </Button>
              <Button type="submit" disabled={isMutating}>
                {isMutating && (
                  <Loader2 aria-hidden="true" className="size-4 animate-spin" />
                )}
                Simpan Perpanjangan
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Dialog Koreksi Catatan Keamanan */}
      <Dialog
        open={Boolean(editing)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !isMutating) setEditing(null)
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              Koreksi Catatan: {editing?.studentName} ({editing?.studentNis})
            </DialogTitle>
            <DialogDescription>
              Memerlukan alasan koreksi wajib. Perubahan waktu tidak mengubah
              absensi yang sudah tersimpan secara otomatis.
            </DialogDescription>
          </DialogHeader>

          <form
            className="space-y-4"
            onSubmit={correctForm.handleSubmit(handleCorrect)}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="sec-corr-dep">Waktu Keluar (WIB)</Label>
                <Input
                  id="sec-corr-dep"
                  type="datetime-local"
                  disabled={isMutating}
                  {...correctForm.register('departedLocal')}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="sec-corr-exp">Rencana Kembali (WIB)</Label>
                <Input
                  id="sec-corr-exp"
                  type="datetime-local"
                  disabled={isMutating}
                  {...correctForm.register('expectedReturnLocal')}
                />
              </div>
              <div className="space-y-1.5 sm:col-span-2">
                <Label htmlFor="sec-corr-ret">
                  Waktu Kembali Aktual (WIB, kosongkan jika masih di luar)
                </Label>
                <Input
                  id="sec-corr-ret"
                  type="datetime-local"
                  disabled={isMutating}
                  {...correctForm.register('returnedLocal')}
                />
              </div>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sec-corr-dest">Tujuan</Label>
              <Input
                id="sec-corr-dest"
                disabled={isMutating}
                {...correctForm.register('destination')}
              />
              {correctForm.formState.errors.destination && (
                <p className="text-xs text-destructive">
                  {correctForm.formState.errors.destination.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sec-corr-note">Catatan (opsional)</Label>
              <Textarea
                id="sec-corr-note"
                rows={2}
                disabled={isMutating}
                {...correctForm.register('note')}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="sec-corr-reason">Alasan Koreksi (wajib)</Label>
              <Textarea
                id="sec-corr-reason"
                rows={2}
                placeholder="Contoh: Salah catat waktu kembali oleh petugas keamanan"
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

      {/* Konfirmasi Catat Kembali */}
      <ConfirmDialog
        open={Boolean(confirmReturnTarget)}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !busyId) setConfirmReturnTarget(null)
        }}
        title="Konfirmasi Kembali ke Pondok"
        description={
          confirmReturnTarget
            ? `Catat ${confirmReturnTarget.studentName} (${confirmReturnTarget.studentNis}) telah kembali ke pondok sekarang?`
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
              Daftar Izin Keluar &amp; Pulang Santri
            </CardTitle>
            <CardDescription>
              Santri yang masih di luar dan terlambat kembali ditampilkan paling
              atas. Mencakup catatan operasional maupun hasil migrasi legacy.
            </CardDescription>
          </div>
          <CardAction>
            <div className="flex flex-wrap items-center gap-2">
              {canRecord && (
                <Button type="button" size="sm" onClick={openDepartDialog}>
                  <Plus aria-hidden="true" className="size-4" />
                  Catat Keluar / Pulang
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
              <Label htmlFor="sec-filter-state" className="text-xs">
                Status
              </Label>
              <Select
                value={draftState || ALL_VALUE}
                onValueChange={(val) =>
                  setDraftState(
                    val === ALL_VALUE ? '' : (val as GatePassStateFilter),
                  )
                }
              >
                <SelectTrigger id="sec-filter-state" className="w-full">
                  <SelectValue placeholder="Semua status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>Semua status</SelectItem>
                  <SelectItem value="OUT">Sedang di Luar</SelectItem>
                  <SelectItem value="OVERDUE">Terlambat Kembali</SelectItem>
                  <SelectItem value="RETURNED">Sudah Kembali</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="sec-filter-source" className="text-xs">
                Sumber Data
              </Label>
              <Select
                value={draftSource || ALL_VALUE}
                onValueChange={(val) =>
                  setDraftSource(
                    val === ALL_VALUE ? '' : (val as GatePassSourceFilter),
                  )
                }
              >
                <SelectTrigger id="sec-filter-source" className="w-full">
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
              <Label htmlFor="sec-filter-search" className="text-xs">
                Cari Santri / Tujuan
              </Label>
              <Input
                id="sec-filter-search"
                placeholder="Nama, NIS, atau tujuan..."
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
              <span>Memuat daftar keluar–kembali santri...</span>
            </div>
          ) : status === 'forbidden' ? (
            <Alert variant="destructive">
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>Akses Keamanan Ditolak</AlertTitle>
              <AlertDescription>
                {errorMessage ??
                  'Akun Anda tidak memiliki izin melihat catatan keamanan.'}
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
              Tidak ada catatan keluar–kembali pada filter saat ini.
            </div>
          ) : (
            <>
              {/* Tampilan Kartu Mobile */}
              <div className="space-y-3 md:hidden">
                {items.map((pass) => (
                  <div
                    key={pass.id}
                    className="space-y-2.5 rounded-lg border bg-card p-3.5 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-foreground">
                          {pass.studentName}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {pass.studentNis} · {pass.dormitoryName}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-1">
                        {renderStatusBadge(pass)}
                        {pass.source === 'LEGACY' && (
                          <Badge variant="outline" className="text-[10px]">
                            Migrasi Legacy
                          </Badge>
                        )}
                      </div>
                    </div>

                    <div className="space-y-1 text-xs">
                      <p className="font-medium text-foreground">
                        {pass.destination}
                      </p>
                      {pass.note && (
                        <p className="text-muted-foreground">{pass.note}</p>
                      )}
                      <p className="text-muted-foreground">
                        Keluar: {formatJakartaDateTime(pass.departedAt)}
                      </p>
                      {pass.expectedReturnAt && (
                        <p className="text-muted-foreground">
                          Rencana kembali:{' '}
                          {formatJakartaDateTime(pass.expectedReturnAt)}
                        </p>
                      )}
                      {pass.returnedAt && (
                        <p className="text-emerald-700 dark:text-emerald-300">
                          Kembali: {formatJakartaDateTime(pass.returnedAt)}
                        </p>
                      )}
                    </div>

                    {(canRecord && !pass.returnedAt) || canCorrect ? (
                      <div className="flex flex-wrap gap-2 border-t pt-2.5">
                        {canRecord && !pass.returnedAt && (
                          <>
                            <Button
                              type="button"
                              size="sm"
                              className="flex-1"
                              disabled={busyId === pass.id || isMutating}
                              onClick={() => setConfirmReturnTarget(pass)}
                            >
                              <LogIn aria-hidden="true" className="size-3.5" />
                              Catat Kembali
                            </Button>
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
                              disabled={isMutating}
                              onClick={() => openExtend(pass)}
                            >
                              <CalendarClock
                                aria-hidden="true"
                                className="size-3.5"
                              />
                              Perpanjang
                            </Button>
                          </>
                        )}
                        {canCorrect && (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            disabled={isMutating}
                            onClick={() => openCorrection(pass)}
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
                      <TableHead>Tujuan &amp; Catatan</TableHead>
                      <TableHead>Waktu Keluar / Kembali</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Aksi</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((pass) => (
                      <TableRow key={pass.id}>
                        <TableCell>
                          <div className="font-medium">{pass.studentName}</div>
                          <div className="text-xs text-muted-foreground">
                            {pass.studentNis} · {pass.dormitoryName}
                          </div>
                        </TableCell>
                        <TableCell className="max-w-xs">
                          <div className="text-sm font-medium">
                            {pass.destination}
                          </div>
                          {pass.note && (
                            <div className="text-xs text-muted-foreground">
                              {pass.note}
                            </div>
                          )}
                        </TableCell>
                        <TableCell className="text-xs">
                          <div>
                            <span className="text-muted-foreground">
                              Keluar:{' '}
                            </span>
                            {formatJakartaDateTime(pass.departedAt)}
                          </div>
                          {pass.expectedReturnAt && (
                            <div>
                              <span className="text-muted-foreground">
                                Rencana:{' '}
                              </span>
                              {formatJakartaDateTime(pass.expectedReturnAt)}
                            </div>
                          )}
                          {pass.returnedAt && (
                            <div>
                              <span className="text-muted-foreground">
                                Kembali:{' '}
                              </span>
                              {formatJakartaDateTime(pass.returnedAt)}
                            </div>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="flex flex-col items-start gap-1">
                            {renderStatusBadge(pass)}
                            {pass.source === 'LEGACY' && (
                              <Badge variant="outline" className="text-[10px]">
                                Migrasi Legacy
                              </Badge>
                            )}
                          </div>
                        </TableCell>
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            {canRecord && !pass.returnedAt && (
                              <>
                                <Button
                                  type="button"
                                  size="xs"
                                  disabled={busyId === pass.id || isMutating}
                                  onClick={() => setConfirmReturnTarget(pass)}
                                >
                                  <LogIn
                                    aria-hidden="true"
                                    className="size-3"
                                  />
                                  Catat Kembali
                                </Button>
                                <Button
                                  type="button"
                                  size="xs"
                                  variant="outline"
                                  disabled={isMutating}
                                  onClick={() => openExtend(pass)}
                                >
                                  <CalendarClock
                                    aria-hidden="true"
                                    className="size-3"
                                  />
                                  Perpanjang
                                </Button>
                              </>
                            )}
                            {canCorrect && (
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                disabled={isMutating}
                                onClick={() => openCorrection(pass)}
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
              itemLabel="catatan"
              disabled={status === 'loading'}
              onPageChange={onPageChange}
            />
          )}
        </CardContent>
      </Card>
    </div>
  )
}
