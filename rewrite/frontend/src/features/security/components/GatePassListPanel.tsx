import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Loader2,
  LogIn,
  LogOut,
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
  correctSecurityGatePass,
  recordSecurityDeparture,
  recordSecurityReturn,
  type SecurityGatePass,
} from '../api/security'
import type { GatePassListStatus } from '../hooks/use-gate-passes'
import {
  correctGatePassFormSchema,
  formatJakartaDateTime,
  isoToJakartaLocalInput,
  localInputToJakartaRfc3339,
  recordDepartureFormSchema,
  type CorrectGatePassFormValues,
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
  const [showDepartForm, setShowDepartForm] = useState(false)
  const [editing, setEditing] = useState<SecurityGatePass | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [isMutating, setIsMutating] = useState(false)
  const [feedback, setFeedback] = useState<{
    kind: 'success' | 'error'
    title: string
    message: string
    requestId?: string | null
  } | null>(null)

  const departForm = useForm<RecordDepartureFormValues>({
    resolver: zodResolver(recordDepartureFormSchema),
    defaultValues: {
      studentId: '',
      destination: '',
      expectedReturnLocal: '',
      note: '',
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
      setShowDepartForm(false)
      departForm.reset()
      setFeedback({
        kind: 'success',
        title: 'Santri Keluar Tercatat',
        message: `${res.data.studentName} (${res.data.studentNis}) tercatat keluar menuju "${res.data.destination}". Pilihan awal absensi akan mengikuti izin selama periode keluar.`,
        requestId: res.meta.requestId || null,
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
          title: 'Gagal Mencatat Santri Keluar',
          message: error.message,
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

  const handleReturn = async (pass: SecurityGatePass) => {
    if (busyId || isMutating) return
    setBusyId(pass.id)
    setFeedback(null)
    try {
      const res = await recordSecurityReturn(pass.id, {
        expectedRevision: pass.revision,
      })
      setFeedback({
        kind: 'success',
        title: 'Santri Kembali Tercatat',
        message: `${res.data.studentName} tercatat kembali pada ${formatJakartaDateTime(res.data.returnedAt)}.`,
        requestId: res.meta.requestId || null,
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
          title: 'Gagal Mencatat Kepulangan',
          message: error.message,
          requestId: error.requestId,
        })
        if (error.status === 409) await onReload()
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Mencatat Kepulangan',
          message: 'Terjadi gangguan jaringan saat menghubungi server.',
        })
      }
    } finally {
      setBusyId(null)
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
      setFeedback({
        kind: 'success',
        title: 'Koreksi Catatan Keamanan Tersimpan',
        message: `Catatan keluar-kembali ${res.data.studentName} diperbarui (Revisi ${res.data.revision}). Absensi yang sudah tersimpan tidak diubah otomatis.`,
        requestId: res.meta.requestId || null,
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
          title: 'Gagal Menyimpan Koreksi',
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
          message: 'Terjadi gangguan jaringan saat menghubungi server.',
        })
      }
    } finally {
      setIsMutating(false)
    }
  }

  return (
    <div className="space-y-4">
      {feedback && (
        <Alert
          variant={feedback.kind === 'error' ? 'destructive' : 'default'}
          className={
            feedback.kind === 'success'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100'
              : undefined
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
              <p className="mt-1 font-mono text-xs opacity-90">
                ID permintaan: {feedback.requestId}
              </p>
            )}
          </AlertDescription>
        </Alert>
      )}

      {showDepartForm && canRecord && (
        <Card className="border-primary/40">
          <CardHeader className="border-b border-border/70">
            <CardTitle className="text-base">
              Catat Santri Keluar Pondok
            </CardTitle>
            <CardDescription>
              Masukkan UUID santri aktif dalam cakupan asrama Anda, tujuan
              keluar, dan rencana kembali (opsional).
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            <form
              onSubmit={departForm.handleSubmit((v) => void handleDepart(v))}
              className="space-y-3"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="gate-depart-student">UUID Santri Aktif</Label>
                  <Input
                    id="gate-depart-student"
                    placeholder="00000000-0000-4000-8000-000000009001"
                    className="font-mono text-xs"
                    {...departForm.register('studentId')}
                  />
                  {departForm.formState.errors.studentId && (
                    <p className="text-xs text-destructive">
                      {departForm.formState.errors.studentId.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="gate-depart-dest">Tujuan Keluar</Label>
                  <Input
                    id="gate-depart-dest"
                    placeholder="Contoh: Urusan keluarga / Klinik"
                    {...departForm.register('destination')}
                  />
                  {departForm.formState.errors.destination && (
                    <p className="text-xs text-destructive">
                      {departForm.formState.errors.destination.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1">
                  <Label htmlFor="gate-depart-expected">
                    Rencana Kembali (WIB, opsional)
                  </Label>
                  <Input
                    id="gate-depart-expected"
                    type="datetime-local"
                    {...departForm.register('expectedReturnLocal')}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="gate-depart-note">Catatan (opsional)</Label>
                  <Input
                    id="gate-depart-note"
                    placeholder="Contoh: Dijemput wali santri"
                    {...departForm.register('note')}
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
                    'Simpan Catatan Keluar'
                  )}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isMutating}
                  onClick={() => setShowDepartForm(false)}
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
              Koreksi Catatan Keamanan — {editing.studentName}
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
                  <Label htmlFor="gate-corr-departed">Waktu Keluar (WIB)</Label>
                  <Input
                    id="gate-corr-departed"
                    type="datetime-local"
                    {...correctForm.register('departedLocal')}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="gate-corr-expected">
                    Rencana Kembali (WIB)
                  </Label>
                  <Input
                    id="gate-corr-expected"
                    type="datetime-local"
                    {...correctForm.register('expectedReturnLocal')}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="gate-corr-returned">
                    Waktu Kembali (WIB)
                  </Label>
                  <Input
                    id="gate-corr-returned"
                    type="datetime-local"
                    {...correctForm.register('returnedLocal')}
                  />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="gate-corr-dest">Tujuan</Label>
                  <Input
                    id="gate-corr-dest"
                    {...correctForm.register('destination')}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="gate-corr-reason">
                    Alasan Koreksi (wajib)
                  </Label>
                  <Input
                    id="gate-corr-reason"
                    placeholder="Contoh: Koreksi jam kembali aktual dari pos satpam"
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
              <LogOut aria-hidden="true" size={16} className="text-primary" />
              Pemantauan Santri Keluar–Kembali
            </CardTitle>
            <CardDescription>
              Santri yang sedang di luar ditampilkan terlebih dahulu. Santri
              melewati rencana kembali ditandai terlambat.
            </CardDescription>
          </div>
          <CardAction className="flex items-center gap-2">
            {canRecord && (
              <Button
                type="button"
                size="sm"
                onClick={() => setShowDepartForm((v) => !v)}
              >
                <Plus aria-hidden="true" size={14} />
                Catat Santri Keluar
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
              <Label htmlFor="gate-filter-state" className="text-xs">
                Status Keberadaan
              </Label>
              <Select
                value={draftState || ALL_VALUE}
                onValueChange={(v) =>
                  setDraftState(
                    v === ALL_VALUE ? '' : (v as GatePassStateFilter),
                  )
                }
              >
                <SelectTrigger id="gate-filter-state" className="w-full">
                  <SelectValue placeholder="Semua status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>Semua status</SelectItem>
                  <SelectItem value="OUT">Belum Kembali (Di Luar)</SelectItem>
                  <SelectItem value="OVERDUE">Terlambat Kembali</SelectItem>
                  <SelectItem value="RETURNED">Sudah Kembali</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1">
              <Label htmlFor="gate-filter-source" className="text-xs">
                Sumber Data
              </Label>
              <Select
                value={draftSource || ALL_VALUE}
                onValueChange={(v) =>
                  setDraftSource(
                    v === ALL_VALUE ? '' : (v as GatePassSourceFilter),
                  )
                }
              >
                <SelectTrigger id="gate-filter-source" className="w-full">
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
              <Label htmlFor="gate-filter-search" className="text-xs">
                Cari Nama / NIS / Tujuan
              </Label>
              <Input
                id="gate-filter-search"
                value={draftSearch}
                onChange={(e) => setDraftSearch(e.target.value)}
                placeholder="Nama santri, NIS, atau tujuan…"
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
              Memuat daftar keamanan keluar-kembali…
            </div>
          ) : status === 'forbidden' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>
                Akses Keamanan Ditolak
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {errorMessage ??
                    'Halaman ini memerlukan permission security.gate:view dalam cakupan asrama Anda.'}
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
                Gagal Memuat Catatan Keamanan
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  {errorMessage ??
                    'Terjadi gangguan saat memuat daftar keamanan keluar-kembali.'}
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
                Belum ada catatan keluar-kembali pada filter ini
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Santri</TableHead>
                    <TableHead>Tujuan &amp; Catatan</TableHead>
                    <TableHead>Keluar / Rencana Kembali</TableHead>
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
                      <TableCell className="text-xs">
                        <p className="font-medium">{item.destination}</p>
                        {item.note && (
                          <p className="text-muted-foreground">{item.note}</p>
                        )}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        <p>Keluar: {formatJakartaDateTime(item.departedAt)}</p>
                        <p>
                          Rencana:{' '}
                          {formatJakartaDateTime(item.expectedReturnAt)}
                        </p>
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
                          {item.returnedAt ? (
                            <Badge
                              variant="outline"
                              className="border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
                            >
                              Sudah Kembali
                            </Badge>
                          ) : item.isOverdue ? (
                            <Badge variant="destructive" className="gap-1">
                              <AlertTriangle aria-hidden="true" size={11} />
                              Terlambat Kembali
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                            >
                              Di Luar Pondok
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      {(canRecord || canCorrect) && (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            {canRecord && !item.returnedAt && (
                              <Button
                                type="button"
                                size="xs"
                                disabled={busyId === item.id || isMutating}
                                onClick={() => void handleReturn(item)}
                              >
                                <LogIn aria-hidden="true" size={12} />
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
          <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 text-xs text-muted-foreground">
            <span>
              Halaman {pagination.page} dari{' '}
              {Math.max(1, pagination.totalPages)} ({pagination.total} catatan)
            </span>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={status === 'loading' || pagination.page <= 1}
                onClick={() => onPageChange(pagination.page - 1)}
              >
                <ChevronLeft aria-hidden="true" size={12} />
                Sebelumnya
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={
                  status === 'loading' ||
                  pagination.page >= Math.max(1, pagination.totalPages)
                }
                onClick={() => onPageChange(pagination.page + 1)}
              >
                Berikutnya
                <ChevronRight aria-hidden="true" size={12} />
              </Button>
            </div>
          </CardFooter>
        )}
      </Card>
    </div>
  )
}
