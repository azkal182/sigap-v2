import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Edit3,
  Eye,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import { useMemo } from 'react'
import { Link } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { ApiPaginationMeta } from '@/lib/api-client'
import type { AttendanceMonitorItem } from '../api/attendance'
import type { AttendanceMonitorStatus } from '../hooks/use-attendance-monitor'
import { formatJakartaDateLong } from '../schemas/attendance-schemas'
import { AttendanceMonitorStateBadge } from './AttendanceStatusBadge'

export interface AttendanceMonitorPanelProps {
  todayDate: string
  status: AttendanceMonitorStatus
  items: AttendanceMonitorItem[]
  pagination: ApiPaginationMeta
  page: number
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  canViewAttendance: boolean
  canCorrectAttendance: boolean
  onPageChange: (page: number) => void
  onRetry: () => Promise<void>
}

export function AttendanceMonitorPanel({
  todayDate,
  status,
  items,
  pagination,
  page,
  requestId,
  errorCode,
  errorMessage,
  canViewAttendance,
  canCorrectAttendance,
  onPageChange,
  onRetry,
}: AttendanceMonitorPanelProps) {
  const pageCounts = useMemo(() => {
    let open = 0
    let saved = 0
    let recon = 0
    for (const item of items) {
      if (item.state === 'OPEN') open += 1
      else if (item.state === 'SAVED') saved += 1
      else recon += 1
    }
    return { open, saved, recon }
  }, [items])

  return (
    <div className="space-y-4">
      <Alert className="border-sky-500/30 bg-sky-500/5 text-foreground">
        <Info aria-hidden="true" className="text-sky-600" />
        <AlertTitle>Pemantauan Jadwal Hari Ini (Waktu Jakarta)</AlertTitle>
        <AlertDescription>
          Menampilkan status pengisian jadwal untuk{' '}
          <strong>
            {formatJakartaDateLong(todayDate)} ({todayDate})
          </strong>
          : <strong>Belum Diisi (OPEN)</strong>,{' '}
          <strong>Sudah Tersimpan (SAVED)</strong>, atau{' '}
          <strong>Perlu Rekonsiliasi (NEEDS_RECONCILIATION)</strong>. Jadwal
          berinterval terbalik atau bentrok aktif hanya ditandai dan tidak
          diperbaiki otomatis.
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader className="border-b border-border/70">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <Eye aria-hidden="true" size={16} className="text-primary" />
              Status Jadwal Hari Ini
            </CardTitle>
            <CardDescription>
              {status === 'ready'
                ? `${pagination.total} jadwal dalam cakupan pemantauan Anda`
                : 'Memuat daftar pemantauan absensi hari ini…'}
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

        <CardContent className="space-y-4 pt-4">
          {status === 'loading' || status === 'idle' ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" size={16} className="animate-spin" />
              Memuat status absensi hari ini…
            </div>
          ) : status === 'forbidden' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>
                Akses Monitoring Absensi Ditolak
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {errorMessage ??
                    'Akun Anda tidak memiliki izin attendance:monitor.'}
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
                Tidak ada jadwal operasional hari ini dalam cakupan Anda
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Belum terdapat jadwal aktif yang berlaku pada{' '}
                {formatJakartaDateLong(todayDate)}.
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="text-muted-foreground">
                  Ringkasan halaman ini:
                </span>
                <Badge
                  variant="outline"
                  className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                >
                  OPEN: {pageCounts.open}
                </Badge>
                <Badge
                  variant="outline"
                  className="border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                >
                  SAVED: {pageCounts.saved}
                </Badge>
                {pageCounts.recon > 0 && (
                  <Badge variant="destructive">
                    NEEDS_RECONCILIATION: {pageCounts.recon}
                  </Badge>
                )}
              </div>

              <div className="overflow-x-auto rounded-lg border border-border/80">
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
            </div>
          )}
        </CardContent>

        {status === 'ready' && pagination.totalPages > 1 && (
          <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70">
            <p className="text-xs text-muted-foreground">
              Halaman {pagination.page} dari {pagination.totalPages} (total{' '}
              {pagination.total} jadwal)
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
