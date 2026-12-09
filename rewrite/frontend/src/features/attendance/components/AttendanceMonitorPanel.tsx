import {
  AlertCircle,
  ClipboardCheck,
  Edit3,
  Eye,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
} from 'lucide-react'
import { useState } from 'react'
import { Link } from 'react-router'
import { PaginationBar } from '@/components/shared'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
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
import type { ApiPaginationMeta } from '@/lib/api-client'
import type {
  AttendanceMonitorItem,
  AttendanceMonitorSummary,
} from '../api/attendance'
import type {
  AttendanceMonitorStatus,
  MonitorStateFilter,
} from '../hooks/use-attendance-monitor'
import { formatJakartaDateLong } from '../schemas/attendance-schemas'
import { AttendanceMonitorStateBadge } from './AttendanceStatusBadge'

const ALL_VALUE = '__all__'

export interface AttendanceMonitorPanelProps {
  todayDate: string
  status: AttendanceMonitorStatus
  items: AttendanceMonitorItem[]
  pagination: ApiPaginationMeta
  summary: AttendanceMonitorSummary | null
  page: number
  stateFilter: MonitorStateFilter
  search: string
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  canViewAttendance: boolean
  canCorrectAttendance: boolean
  onApplyFilters: (nextState: MonitorStateFilter, nextSearch: string) => void
  onResetFilters: () => void
  onPageChange: (nextPage: number) => void
  onRetry: () => Promise<void>
}

export function AttendanceMonitorPanel({
  todayDate,
  status,
  items,
  pagination,
  summary,
  page,
  stateFilter,
  search,
  requestId,
  errorCode,
  errorMessage,
  canViewAttendance,
  canCorrectAttendance,
  onApplyFilters,
  onResetFilters,
  onPageChange,
  onRetry,
}: AttendanceMonitorPanelProps) {
  const [draftState, setDraftState] = useState<MonitorStateFilter>(stateFilter)
  const [draftSearch, setDraftSearch] = useState(search)

  const pageCounts = items.reduce(
    (acc, item) => {
      if (item.state === 'OPEN') acc.open += 1
      else if (item.state === 'SAVED') acc.saved += 1
      else acc.recon += 1
      return acc
    },
    { open: 0, saved: 0, recon: 0 },
  )

  const openTotal = summary ? summary.open : pageCounts.open
  const savedTotal = summary ? summary.saved : pageCounts.saved
  const reconTotal = summary ? summary.needsReconciliation : pageCounts.recon

  const handleFilterSubmit = (event: React.FormEvent) => {
    event.preventDefault()
    onApplyFilters(draftState, draftSearch.trim())
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader className="border-b border-border/70">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Eye aria-hidden="true" size={16} className="text-primary" />
              Pemantauan Jadwal Hari Ini
            </CardTitle>
            <CardDescription>
              Tanggal operasional Jakarta (WIB):{' '}
              <strong className="text-foreground">
                {formatJakartaDateLong(todayDate)} ({todayDate})
              </strong>
              .
            </CardDescription>
          </div>
          <CardAction>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={status === 'loading'}
              onClick={() => void onRetry()}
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

        <CardContent className="space-y-4">
          <form
            onSubmit={handleFilterSubmit}
            className="grid gap-3 rounded-lg border bg-muted/20 p-3 sm:grid-cols-2 lg:grid-cols-3"
          >
            <div className="space-y-1">
              <Label htmlFor="monitor-filter-state" className="text-xs">
                Status Pengisian
              </Label>
              <Select
                value={draftState || ALL_VALUE}
                onValueChange={(val) =>
                  setDraftState(
                    val === ALL_VALUE ? '' : (val as MonitorStateFilter),
                  )
                }
              >
                <SelectTrigger id="monitor-filter-state" className="w-full">
                  <SelectValue placeholder="Semua status" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>Semua status</SelectItem>
                  <SelectItem value="OPEN">Belum Diisi</SelectItem>
                  <SelectItem value="SAVED">Tersimpan</SelectItem>
                  <SelectItem value="NEEDS_RECONCILIATION">
                    Perlu Rekonsiliasi
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label htmlFor="monitor-filter-search" className="text-xs">
                Cari Kelas, Asrama, Mapel, atau Pengajar
              </Label>
              <Input
                id="monitor-filter-search"
                placeholder="Contoh: Kelas 1A, Nahwu, Ustadz..."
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
              <Loader2 aria-hidden="true" size={16} className="animate-spin" />
              Memuat status absensi jadwal hari ini...
            </div>
          ) : status === 'forbidden' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>Akses Monitoring Ditolak</AlertTitle>
              <AlertDescription className="space-y-1">
                <p>
                  {errorMessage ??
                    'Akun Anda tidak memiliki izin untuk memantau absensi jadwal hari ini.'}
                </p>
                {requestId && (
                  <p className="font-mono text-xs opacity-90">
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
                Gagal Memuat Monitoring Absensi
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  {errorMessage ??
                    'Terjadi gangguan layanan saat memuat monitoring absensi.'}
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
                  onClick={() => void onRetry()}
                >
                  Coba Lagi
                </Button>
              </AlertDescription>
            </Alert>
          ) : items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center">
              <p className="text-sm font-medium text-foreground">
                Tidak ada jadwal operasional hari ini pada filter saat ini
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Belum terdapat jadwal aktif yang cocok pada{' '}
                {formatJakartaDateLong(todayDate)}.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground">
                  {summary ? 'Ringkasan hari ini:' : 'Ringkasan halaman ini:'}
                </span>
                <Badge
                  variant="outline"
                  className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                >
                  Belum Diisi: {openTotal}
                </Badge>
                <Badge
                  variant="outline"
                  className="border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                >
                  Tersimpan: {savedTotal}
                </Badge>
                {reconTotal > 0 && (
                  <Badge variant="destructive">
                    Perlu Rekonsiliasi: {reconTotal}
                  </Badge>
                )}
              </div>

              {/* Tampilan Kartu Mobile */}
              <div className="space-y-3 md:hidden">
                {items.map((item) => (
                  <div
                    key={item.scheduleId}
                    className="space-y-2.5 rounded-lg border bg-card p-3.5 shadow-2xs"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-mono text-xs font-semibold text-muted-foreground">
                          Slot #{item.slotNumber}
                        </p>
                        <p className="font-semibold text-foreground">
                          {item.subjectName} — {item.className}
                        </p>
                        <p className="text-xs text-muted-foreground">
                          {item.dormitoryName} · {item.teacherName}
                        </p>
                      </div>
                      <AttendanceMonitorStateBadge state={item.state} />
                    </div>

                    {(canViewAttendance || canCorrectAttendance) && (
                      <div className="flex flex-wrap gap-2 border-t pt-2.5">
                        {canViewAttendance &&
                          item.state !== 'NEEDS_RECONCILIATION' && (
                            <Link
                              to={`/attendance/take/${item.scheduleId}`}
                              state={{
                                scheduleContext: {
                                  classId: item.classId,
                                  className: item.className,
                                  dormitoryId: item.dormitoryId,
                                  dormitoryName: item.dormitoryName,
                                  subjectName: item.subjectName,
                                  teacherName: item.teacherName,
                                  slotNumber: item.slotNumber,
                                },
                              }}
                              className={buttonVariants({
                                size: 'sm',
                                variant: 'outline',
                                className: 'flex-1',
                              })}
                            >
                              <ClipboardCheck aria-hidden="true" size={14} />
                              Pratinjau
                            </Link>
                          )}
                        {canCorrectAttendance && item.state !== 'OPEN' && (
                          <Link
                            to={`/attendance/corrections?dormitoryId=${encodeURIComponent(item.dormitoryId)}&classId=${encodeURIComponent(item.classId)}&date=${encodeURIComponent(todayDate)}`}
                            className={buttonVariants({
                              size: 'sm',
                              variant: 'outline',
                              className: 'flex-1',
                            })}
                          >
                            <Edit3 aria-hidden="true" size={14} />
                            Koreksi
                          </Link>
                        )}
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {/* Tampilan Tabel Desktop */}
              <div className="hidden rounded-lg border border-border/80 md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Slot</TableHead>
                      <TableHead>Kelas &amp; Asrama</TableHead>
                      <TableHead>Mata Pelajaran</TableHead>
                      <TableHead>Pengajar</TableHead>
                      <TableHead>Status</TableHead>
                      {(canViewAttendance || canCorrectAttendance) && (
                        <TableHead className="text-right">Tindakan</TableHead>
                      )}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {items.map((item) => (
                      <TableRow key={item.scheduleId}>
                        <TableCell className="font-mono text-xs font-semibold">
                          Slot #{item.slotNumber}
                        </TableCell>
                        <TableCell>
                          <div className="font-medium text-foreground">
                            {item.className}
                          </div>
                          <div className="text-xs text-muted-foreground">
                            {item.dormitoryName}
                          </div>
                        </TableCell>
                        <TableCell className="font-medium">
                          {item.subjectName}
                        </TableCell>
                        <TableCell className="text-xs text-muted-foreground">
                          {item.teacherName}
                        </TableCell>
                        <TableCell>
                          <AttendanceMonitorStateBadge state={item.state} />
                        </TableCell>
                        {(canViewAttendance || canCorrectAttendance) && (
                          <TableCell className="text-right">
                            <div className="flex justify-end gap-1.5">
                              {canViewAttendance &&
                                item.state !== 'NEEDS_RECONCILIATION' && (
                                  <Link
                                    to={`/attendance/take/${item.scheduleId}`}
                                    state={{
                                      scheduleContext: {
                                        classId: item.classId,
                                        className: item.className,
                                        dormitoryId: item.dormitoryId,
                                        dormitoryName: item.dormitoryName,
                                        subjectName: item.subjectName,
                                        teacherName: item.teacherName,
                                        slotNumber: item.slotNumber,
                                      },
                                    }}
                                    className={buttonVariants({
                                      size: 'xs',
                                      variant: 'outline',
                                    })}
                                  >
                                    <ClipboardCheck
                                      aria-hidden="true"
                                      size={12}
                                    />
                                    Pratinjau
                                  </Link>
                                )}
                              {canCorrectAttendance &&
                                item.state !== 'OPEN' && (
                                  <Link
                                    to={`/attendance/corrections?dormitoryId=${encodeURIComponent(item.dormitoryId)}&classId=${encodeURIComponent(item.classId)}&date=${encodeURIComponent(todayDate)}`}
                                    className={buttonVariants({
                                      size: 'xs',
                                      variant: 'outline',
                                    })}
                                  >
                                    <Edit3 aria-hidden="true" size={12} />
                                    Koreksi
                                  </Link>
                                )}
                            </div>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {status === 'ready' && pagination.totalPages > 1 && (
                <PaginationBar
                  page={page}
                  totalPages={pagination.totalPages}
                  total={pagination.total}
                  itemLabel="jadwal"
                  disabled={false}
                  onPageChange={onPageChange}
                />
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
