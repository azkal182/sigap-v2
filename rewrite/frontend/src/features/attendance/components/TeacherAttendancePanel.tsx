import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Edit3,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  UserCheck,
} from 'lucide-react'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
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
  correctTeacherAttendance,
  type AttendanceStatus,
  type TeacherAttendanceRecord,
} from '../api/attendance'
import type { TeacherAttendanceListStatus } from '../hooks/use-teacher-attendance'
import {
  ATTENDANCE_STATUS_LABELS,
  ATTENDANCE_STATUS_OPTIONS,
  correctRecordFormSchema,
  type CorrectRecordFormValues,
} from '../schemas/attendance-schemas'
import {
  AttendanceFeedbackAlert,
  type AttendanceMutationFeedback,
} from './AttendanceFeedbackAlert'
import { AttendanceStatusBadge } from './AttendanceStatusBadge'

const ALL_VALUE = '__all__'

export interface TeacherAttendanceFiltersState {
  status: '' | AttendanceStatus
  source: '' | 'CURRENT' | 'LEGACY'
  from: string
  to: string
}

export interface TeacherAttendancePanelProps {
  status: TeacherAttendanceListStatus
  items: TeacherAttendanceRecord[]
  pagination: ApiPaginationMeta | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  canCorrect: boolean
  filters: TeacherAttendanceFiltersState
  onApplyFilters: (next: TeacherAttendanceFiltersState) => void
  onResetFilters: () => void
  onPageChange: (page: number) => void
  onReload: () => Promise<void>
  onUnauthenticated: () => void
}

const ROLE_LABELS: Record<string, string> = {
  PRIMARY: 'Utama',
  SUBSTITUTE: 'Pengganti',
  OVERRIDE: 'Darurat',
}

const MODE_LABELS: Record<string, string> = {
  PRIMARY: 'Diisi Utama',
  SUBSTITUTE: 'Diisi Pengganti',
  AUTHORIZED_OVERRIDE: 'Akses Darurat',
}

export function TeacherAttendancePanel({
  status,
  items,
  pagination,
  requestId,
  errorCode,
  errorMessage,
  canCorrect,
  filters,
  onApplyFilters,
  onResetFilters,
  onPageChange,
  onReload,
  onUnauthenticated,
}: TeacherAttendancePanelProps) {
  const [draftFilters, setDraftFilters] =
    useState<TeacherAttendanceFiltersState>(filters)
  const [editing, setEditing] = useState<TeacherAttendanceRecord | null>(null)
  const [isSaving, setIsSaving] = useState(false)
  const [feedback, setFeedback] = useState<AttendanceMutationFeedback | null>(
    null,
  )

  const form = useForm<CorrectRecordFormValues>({
    resolver: zodResolver(correctRecordFormSchema),
    defaultValues: { status: 'PRESENT', reason: '' },
  })

  const openCorrection = (rec: TeacherAttendanceRecord) => {
    setEditing(rec)
    setFeedback(null)
    form.reset({ status: rec.status, reason: '' })
  }

  const submitCorrection = async (values: CorrectRecordFormValues) => {
    if (!editing || isSaving) return
    setIsSaving(true)
    setFeedback(null)
    try {
      const res = await correctTeacherAttendance(editing.id, {
        expectedRevision: editing.revision,
        status: values.status,
        reason: values.reason.trim(),
      })
      setEditing(null)
      setFeedback({
        kind: 'success',
        title: 'Koreksi Kehadiran Pengajar Tersimpan',
        message: `Status kehadiran ${editing.teacherName} pada ${editing.dateKey} diperbarui menjadi ${ATTENDANCE_STATUS_LABELS[values.status]}.`,
        requestId: res.meta.requestId || null,
      })
      await onReload()
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        if (error.status === 409) {
          setEditing(null)
          setFeedback({
            kind: 'warning',
            title: 'Konflik Revisi — Data Telah Berubah',
            message:
              'Catatan kehadiran pengajar ini telah diubah pengguna lain. Memuat ulang data terbaru.',
            code: error.code,
            requestId: error.requestId,
          })
          await onReload()
          return
        }
        setFeedback({
          kind: 'error',
          title: 'Gagal Menyimpan Koreksi Kehadiran Pengajar',
          message: error.message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Menyimpan Koreksi Kehadiran Pengajar',
          message: 'Terjadi gangguan jaringan saat menghubungi server.',
        })
      }
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <div className="space-y-4">
      <AttendanceFeedbackAlert feedback={feedback} />

      {editing && (
        <Card className="border-primary/40">
          <CardHeader className="border-b border-border/70">
            <CardTitle className="text-base">
              Koreksi Kehadiran Pengajar — {editing.teacherName}
            </CardTitle>
            <CardDescription>
              {editing.subjectName} · {editing.className} (Slot #
              {editing.slotNumber}) · Tanggal {editing.dateKey} · Sumber{' '}
              {editing.source} · Revisi {editing.revision}
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-4">
            <form
              onSubmit={form.handleSubmit((v) => void submitCorrection(v))}
              className="space-y-3"
            >
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="space-y-1">
                  <Label htmlFor="teacher-correct-status">Status Baru</Label>
                  <Controller
                    control={form.control}
                    name="status"
                    render={({ field }) => (
                      <Select
                        value={field.value}
                        onValueChange={(v) =>
                          field.onChange(v as AttendanceStatus)
                        }
                      >
                        <SelectTrigger
                          id="teacher-correct-status"
                          className="w-full"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          {ATTENDANCE_STATUS_OPTIONS.map((opt) => (
                            <SelectItem key={opt} value={opt}>
                              {ATTENDANCE_STATUS_LABELS[opt]}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    )}
                  />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="teacher-correct-reason">
                    Alasan Koreksi (wajib)
                  </Label>
                  <Input
                    id="teacher-correct-reason"
                    placeholder="Contoh: Pengajar utama melaporkan sakit"
                    {...form.register('reason')}
                  />
                  {form.formState.errors.reason && (
                    <p className="text-xs text-destructive">
                      {form.formState.errors.reason.message}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <Button type="submit" size="sm" disabled={isSaving}>
                  {isSaving ? (
                    <>
                      <Loader2
                        aria-hidden="true"
                        size={14}
                        className="animate-spin"
                      />
                      Menyimpan…
                    </>
                  ) : (
                    'Simpan Koreksi'
                  )}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isSaving}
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
              <UserCheck aria-hidden="true" size={16} className="text-primary" />
              Daftar &amp; Riwayat Kehadiran Pengajar
            </CardTitle>
            <CardDescription>
              Menggabungkan catatan sesi operasional baru (Utama, Pengganti,
              Akses Darurat) dan arsip legacy dalam cakupan asrama Anda.
            </CardDescription>
          </div>
          <CardAction>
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
          <div className="grid gap-3 rounded-xl border border-border/70 bg-muted/15 p-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1">
              <Label htmlFor="ta-filter-source" className="text-xs">
                Sumber
              </Label>
              <Select
                value={draftFilters.source || ALL_VALUE}
                onValueChange={(v) =>
                  setDraftFilters((p) => ({
                    ...p,
                    source:
                      v === ALL_VALUE ? '' : (v as 'CURRENT' | 'LEGACY'),
                  }))
                }
              >
                <SelectTrigger id="ta-filter-source" className="w-full">
                  <SelectValue placeholder="Semua sumber" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>Semua sumber</SelectItem>
                  <SelectItem value="CURRENT">Operasional Baru</SelectItem>
                  <SelectItem value="LEGACY">Arsip Legacy</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="ta-filter-status" className="text-xs">
                Status
              </Label>
              <Select
                value={draftFilters.status || ALL_VALUE}
                onValueChange={(v) =>
                  setDraftFilters((p) => ({
                    ...p,
                    status: v === ALL_VALUE ? '' : (v as AttendanceStatus),
                  }))
                }
              >
                <SelectTrigger id="ta-filter-status" className="w-full">
                  <SelectValue placeholder="Semua status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>Semua status</SelectItem>
                  {ATTENDANCE_STATUS_OPTIONS.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {ATTENDANCE_STATUS_LABELS[opt]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="ta-filter-from" className="text-xs">
                Dari Tanggal
              </Label>
              <Input
                id="ta-filter-from"
                type="date"
                value={draftFilters.from}
                onChange={(e) =>
                  setDraftFilters((p) => ({ ...p, from: e.target.value }))
                }
              />
            </div>

            <div className="space-y-1">
              <Label htmlFor="ta-filter-to" className="text-xs">
                Sampai Tanggal
              </Label>
              <Input
                id="ta-filter-to"
                type="date"
                value={draftFilters.to}
                onChange={(e) =>
                  setDraftFilters((p) => ({ ...p, to: e.target.value }))
                }
              />
            </div>

            <div className="flex items-end gap-2">
              <Button
                type="button"
                size="sm"
                className="flex-1"
                disabled={status === 'loading'}
                onClick={() => onApplyFilters(draftFilters)}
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
                  const empty: TeacherAttendanceFiltersState = {
                    status: '',
                    source: '',
                    from: '',
                    to: '',
                  }
                  setDraftFilters(empty)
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
              Memuat daftar kehadiran pengajar…
            </div>
          ) : status === 'forbidden' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>
                Akses Kehadiran Pengajar Ditolak
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {errorMessage ??
                    'Akun Anda tidak memiliki izin membaca riwayat kehadiran pengajar.'}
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
                Gagal Memuat Kehadiran Pengajar
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  {errorMessage ??
                    'Terjadi gangguan saat memuat daftar kehadiran pengajar.'}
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
                Tidak ada catatan kehadiran pengajar pada filter ini
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Tanggal &amp; Slot</TableHead>
                    <TableHead>Pengajar</TableHead>
                    <TableHead>Kelas &amp; Mapel</TableHead>
                    <TableHead>Sumber &amp; Peran</TableHead>
                    <TableHead>Status</TableHead>
                    {canCorrect && (
                      <TableHead className="text-right">Aksi</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map((item) => (
                    <TableRow key={`${item.source}-${item.id}`}>
                      <TableCell className="text-xs">
                        <p className="font-mono font-medium">{item.dateKey}</p>
                        <p className="text-muted-foreground">
                          Slot #{item.slotNumber}
                        </p>
                      </TableCell>
                      <TableCell className="text-xs font-medium">
                        {item.teacherName}
                      </TableCell>
                      <TableCell className="text-xs">
                        <p className="font-medium">
                          {item.subjectName} — {item.className}
                        </p>
                        <p className="text-muted-foreground">
                          {item.dormitoryName}
                        </p>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1">
                          <Badge
                            variant={
                              item.source === 'LEGACY' ? 'secondary' : 'outline'
                            }
                          >
                            {item.source === 'LEGACY'
                              ? 'Arsip Legacy'
                              : 'Operasional'}
                          </Badge>
                          {item.roleInSession && (
                            <Badge variant="outline">
                              {ROLE_LABELS[item.roleInSession] ??
                                item.roleInSession}
                            </Badge>
                          )}
                          {item.filledByMode && (
                            <Badge
                              variant="outline"
                              className="text-[10px] text-muted-foreground"
                            >
                              {MODE_LABELS[item.filledByMode] ??
                                item.filledByMode}
                            </Badge>
                          )}
                        </div>
                      </TableCell>
                      <TableCell>
                        <div className="space-y-1">
                          <AttendanceStatusBadge status={item.status} />
                          {item.source === 'LEGACY' &&
                            item.sourceStatus &&
                            item.sourceStatus !== item.status && (
                              <p className="text-[11px] text-muted-foreground">
                                Sumber awal:{' '}
                                {ATTENDANCE_STATUS_LABELS[item.sourceStatus]}
                              </p>
                            )}
                          {item.legacyAbsentDisclaimer && (
                            <p className="flex items-center gap-1 text-[11px] text-amber-800 dark:text-amber-200">
                              <Info aria-hidden="true" size={11} />
                              Default ABSENT legacy bukan konfirmasi
                              ketidakhadiran
                            </p>
                          )}
                        </div>
                      </TableCell>
                      {canCorrect && (
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            onClick={() => openCorrection(item)}
                          >
                            <Edit3 aria-hidden="true" size={12} />
                            Koreksi
                          </Button>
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
