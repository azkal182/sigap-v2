import {
  AlertCircle,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  ClipboardList,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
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
import type { ApiPaginationMeta } from '@/lib/api-client'
import type { StudentAttendanceHistoryItem } from '../api/attendance'
import type { StudentAttendanceHistoryStatus } from '../hooks/use-student-attendance-history'
import { ATTENDANCE_STATUS_LABELS } from '../schemas/attendance-schemas'
import { AttendanceStatusBadge } from './AttendanceStatusBadge'

export interface StudentAttendanceHistoryPanelProps {
  status: StudentAttendanceHistoryStatus
  items: StudentAttendanceHistoryItem[]
  pagination: ApiPaginationMeta
  page: number
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  onPageChange: (page: number) => void
  onRetry: () => Promise<void>
}

export function StudentAttendanceHistoryPanel({
  status,
  items,
  pagination,
  page,
  requestId,
  errorCode,
  errorMessage,
  onPageChange,
  onRetry,
}: StudentAttendanceHistoryPanelProps) {
  return (
    <Card>
      <CardHeader className="border-b border-border/70">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <ClipboardList
              aria-hidden="true"
              size={16}
              className="text-primary"
            />
            Riwayat Absensi Santri
          </CardTitle>
          <CardDescription>
            {status === 'ready'
              ? `${pagination.total} catatan absensi operasional & arsip legacy dalam cakupan akses Anda`
              : 'Memuat riwayat absensi santri…'}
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

      <CardContent className="space-y-3 pt-4">
        <Alert className="border-sky-500/30 bg-sky-500/5 text-foreground">
          <Info aria-hidden="true" className="text-sky-600" />
          <AlertTitle>Catatan Operasional, Arsip Legacy &amp; Batas Cakupan</AlertTitle>
          <AlertDescription>
            Menampilkan catatan absensi baru dan arsip legacy satu per satu
            sesuai cakupan asrama peristiwa. Record ganda ditampilkan terpisah
            dengan penanda <strong>Perlu Rekonsiliasi</strong>; catatan bebas
            yang berpotensi sensitif tidak ditampilkan pada riwayat ini.
          </AlertDescription>
        </Alert>

        {status === 'loading' || status === 'idle' ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 aria-hidden="true" size={16} className="animate-spin" />
            Memuat riwayat absensi santri…
          </div>
        ) : status === 'forbidden' ? (
          <Alert
            variant="destructive"
            className="border-destructive/30 bg-destructive/5"
          >
            <ShieldAlert aria-hidden="true" />
            <AlertTitle>
              Akses Riwayat Absensi Ditolak
              {errorCode ? ` (${errorCode})` : ''}
            </AlertTitle>
            <AlertDescription>
              <p>
                {errorMessage ??
                  'Akun Anda tidak memiliki izin melihat riwayat absensi santri ini.'}
              </p>
              {requestId && (
                <p className="mt-1 font-mono text-xs opacity-90">
                  ID permintaan: {requestId}
                </p>
              )}
            </AlertDescription>
          </Alert>
        ) : status === 'not-found' ? (
          <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center text-xs text-muted-foreground">
            {errorMessage ??
              'Riwayat absensi tidak tersedia untuk santri ini dalam cakupan Anda.'}
          </div>
        ) : status === 'error' ? (
          <Alert
            variant="destructive"
            className="border-destructive/30 bg-destructive/5"
          >
            <AlertCircle aria-hidden="true" />
            <AlertTitle>
              Gagal Memuat Riwayat Absensi
              {errorCode ? ` (${errorCode})` : ''}
            </AlertTitle>
            <AlertDescription className="space-y-2">
              <p>
                {errorMessage ??
                  'Terjadi gangguan saat memuat riwayat absensi santri.'}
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
          <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
            <p className="text-sm font-medium text-foreground">
              Belum ada catatan absensi dalam cakupan akses Anda
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Peristiwa absensi pada asrama di luar cakupan Anda tidak
              ditampilkan.
            </p>
          </div>
        ) : (
          <ul className="space-y-2.5">
            {items.map((item) => {
              const isLegacy = item.sourceStatus !== null
              const statusChanged =
                item.sourceStatus !== null && item.sourceStatus !== item.status

              return (
                <li
                  key={item.id}
                  className={`rounded-xl border p-3.5 ${
                    item.needsReconciliation
                      ? 'border-amber-500/50 bg-amber-500/5'
                      : 'border-border/80 bg-card'
                  }`}
                >
                  <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge
                          variant="outline"
                          className="font-mono text-[11px]"
                        >
                          {item.dateKey}
                        </Badge>
                        <Badge
                          variant="outline"
                          className="font-mono text-[11px]"
                        >
                          Slot #{item.slotNumber}
                        </Badge>
                        <AttendanceStatusBadge status={item.status} />
                        <Badge
                          variant="outline"
                          className={
                            isLegacy
                              ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                              : 'border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200'
                          }
                        >
                          {isLegacy ? 'Arsip Legacy' : 'Operasional'}
                        </Badge>
                        <Badge
                          variant="secondary"
                          className="font-mono text-[11px]"
                        >
                          Rev. {item.revision}
                        </Badge>
                        {item.autoFromPermit && (
                          <Badge
                            variant="outline"
                            className="border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200"
                          >
                            Dari Izin
                          </Badge>
                        )}
                        {item.needsReconciliation && (
                          <Badge variant="destructive" className="gap-1">
                            <AlertTriangle aria-hidden="true" size={11} />
                            Perlu Rekonsiliasi (Data Ganda)
                          </Badge>
                        )}
                      </div>

                      <p className="text-sm font-semibold text-foreground">
                        {item.subjectName} — {item.className}
                      </p>
                      <p className="text-xs text-muted-foreground">
                        {item.dormitoryName} ·{' '}
                        <span className="font-mono text-[11px]">
                          ID: {item.id}
                        </span>
                      </p>

                      {statusChanged && item.sourceStatus && (
                        <p className="text-xs text-amber-900 dark:text-amber-200">
                          Status awal legacy:{' '}
                          <strong>
                            {ATTENDANCE_STATUS_LABELS[item.sourceStatus]}
                          </strong>{' '}
                          (telah dikoreksi menjadi{' '}
                          <strong>
                            {ATTENDANCE_STATUS_LABELS[item.status]}
                          </strong>
                          )
                        </p>
                      )}
                    </div>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </CardContent>

      {status === 'ready' && pagination.totalPages > 1 && (
        <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70">
          <p className="text-xs text-muted-foreground">
            Halaman {pagination.page} dari {pagination.totalPages} (total{' '}
            {pagination.total} catatan absensi)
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
  )
}
