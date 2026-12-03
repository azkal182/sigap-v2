import {
  AlertCircle,
  BookOpen,
  Building2,
  ChevronLeft,
  ChevronRight,
  Clock,
  History,
  Info,
  Loader2,
  RefreshCw,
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
import type { StudentHistoryEvent, StudentHistoryKind } from '../api/students'
import type { StudentHistoryStatus } from '../hooks/use-student-history'
import {
  formatStudentHistoryTime,
  HISTORY_KIND_LABELS,
  HISTORY_STATUS_LABELS,
} from '../schemas/student-mutations'

export interface StudentHistoryPanelProps {
  status: StudentHistoryStatus
  events: StudentHistoryEvent[]
  pagination: ApiPaginationMeta
  page: number
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  onPageChange: (page: number) => void
  onRetry: () => Promise<void>
}

function kindBadgeVariant(
  kind: StudentHistoryKind,
): 'default' | 'secondary' | 'outline' | 'destructive' {
  switch (kind) {
    case 'class':
      return 'secondary'
    case 'dormitory':
      return 'outline'
    case 'lifecycle':
      return 'default'
    case 'legacyExit':
      return 'destructive'
  }
}

export function StudentHistoryPanel({
  status,
  events,
  pagination,
  page,
  requestId,
  errorCode,
  errorMessage,
  onPageChange,
  onRetry,
}: StudentHistoryPanelProps) {
  const canGoPrev = status === 'ready' && page > 1
  const canGoNext =
    status === 'ready' &&
    pagination.totalPages > 0 &&
    page < pagination.totalPages

  return (
    <section aria-label="Riwayat akademik dan status santri">
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <History aria-hidden="true" size={19} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg font-semibold">
                    Riwayat Kelas, Asrama &amp; Status
                  </CardTitle>
                  {status === 'ready' && (
                    <Badge variant="secondary">
                      {pagination.total} Catatan
                    </Badge>
                  )}
                </div>
                <CardDescription className="mt-0.5">
                  Kronologi penempatan kelas, asrama, perubahan status, dan
                  catatan keluar legacy dalam cakupan akses Anda.
                </CardDescription>
              </div>
            </div>

            {status === 'error' && (
              <CardAction>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void onRetry()}
                >
                  <RefreshCw aria-hidden="true" size={14} />
                  Muat ulang
                </Button>
              </CardAction>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          <Alert className="bg-muted/35">
            <Info aria-hidden="true" />
            <AlertTitle>Cakupan Riwayat &amp; Basis Waktu</AlertTitle>
            <AlertDescription>
              Halaman kosong tidak berarti santri tidak memiliki riwayat di luar
              cakupan Anda; riwayat kelas dengan asrama historis ambigu serta
              detail keluar legacy hanya ditampilkan untuk akun bercakupan
              penuh. Waktu bertanda <strong>Zona Tidak Diketahui</strong>{' '}
              mempertahankan nilai sumber legacy dan tidak ditafsirkan sebagai
              UTC.
            </AlertDescription>
          </Alert>

          {status === 'loading' || status === 'idle' ? (
            <div className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-border/70 bg-muted/15 py-12 text-center">
              <Loader2
                aria-hidden="true"
                className="animate-spin text-primary"
                size={22}
              />
              <p
                role="status"
                aria-live="polite"
                className="text-sm font-medium"
              >
                Memuat riwayat santri…
              </p>
              <p className="text-xs text-muted-foreground">
                Memuat halaman {page} sesuai cakupan akses Anda.
              </p>
            </div>
          ) : status === 'error' ||
            status === 'forbidden' ||
            status === 'not-found' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>{errorCode ?? 'SERVICE_UNAVAILABLE'}</AlertTitle>
              <AlertDescription>
                <p>{errorMessage ?? 'Gagal memuat riwayat santri.'}</p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          ) : events.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center">
              <p className="text-sm font-medium text-foreground">
                Tidak ada catatan riwayat dalam cakupan Anda
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Daftar kosong bukan bukti bahwa santri tidak memiliki riwayat
                pada asrama atau catatan legacy di luar cakupan akun Anda.
              </p>
            </div>
          ) : (
            <ol className="space-y-3">
              {events.map((event) => {
                const start = formatStudentHistoryTime(
                  event.startAt,
                  event.timeBasis,
                )
                const end = event.endAt
                  ? formatStudentHistoryTime(event.endAt, event.endTimeBasis)
                  : null
                const statusLabel =
                  HISTORY_STATUS_LABELS[event.status] ?? event.status

                return (
                  <li
                    key={`${event.kind}-${event.id}`}
                    className="rounded-xl border border-border/80 bg-card p-4 shadow-2xs"
                  >
                    <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                      <div className="flex flex-wrap items-center gap-2">
                        <Badge variant={kindBadgeVariant(event.kind)}>
                          {HISTORY_KIND_LABELS[event.kind]}
                        </Badge>
                        <Badge variant="outline">{statusLabel}</Badge>
                        {start.isLegacyUnknown && (
                          <Badge
                            variant="outline"
                            className="border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-200"
                          >
                            Waktu Sumber (Zona Tidak Diketahui)
                          </Badge>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                        <Clock aria-hidden="true" size={13} />
                        <span className="font-mono">{start.text}</span>
                        {end && (
                          <>
                            <span>→</span>
                            <span className="font-mono">{end.text}</span>
                            {end.isLegacyUnknown && !start.isLegacyUnknown && (
                              <Badge
                                variant="outline"
                                className="h-4.5 border-amber-500/50 bg-amber-500/10 px-1.5 text-[10px] text-amber-800 dark:text-amber-200"
                              >
                                Selesai: Zona Tidak Diketahui
                              </Badge>
                            )}
                          </>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-xs text-foreground">
                      {event.dormitoryName && (
                        <span className="inline-flex items-center gap-1.5">
                          <Building2
                            aria-hidden="true"
                            size={13}
                            className="text-muted-foreground"
                          />
                          <span>
                            Asrama: <strong>{event.dormitoryName}</strong>
                          </span>
                        </span>
                      )}
                      {event.className && (
                        <span className="inline-flex items-center gap-1.5">
                          <BookOpen
                            aria-hidden="true"
                            size={13}
                            className="text-muted-foreground"
                          />
                          <span>
                            Kelas: <strong>{event.className}</strong>
                            {event.trackName ? ` (${event.trackName})` : ''}
                          </span>
                        </span>
                      )}
                      {event.teacherName && (
                        <span className="text-muted-foreground">
                          Pengajar:{' '}
                          <strong className="text-foreground">
                            {event.teacherName}
                          </strong>
                        </span>
                      )}
                      {event.score !== null && (
                        <span className="text-muted-foreground">
                          Nilai:{' '}
                          <strong className="font-mono text-foreground">
                            {event.score}
                          </strong>
                        </span>
                      )}
                    </div>

                    {(event.reason || event.notes) && (
                      <div className="mt-2.5 space-y-1 rounded-lg bg-muted/35 px-3 py-2 text-xs">
                        {event.reason && (
                          <p>
                            <span className="font-medium text-muted-foreground">
                              Alasan:{' '}
                            </span>
                            <span className="text-foreground">
                              {event.reason}
                            </span>
                          </p>
                        )}
                        {event.notes && (
                          <p>
                            <span className="font-medium text-muted-foreground">
                              Catatan:{' '}
                            </span>
                            <span className="text-foreground">
                              {event.notes}
                            </span>
                          </p>
                        )}
                      </div>
                    )}
                  </li>
                )
              })}
            </ol>
          )}
        </CardContent>

        <CardFooter className="flex flex-col justify-between gap-3 border-t border-border/70 pt-4 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {status === 'ready' ? (
              <span>
                Halaman {pagination.page} dari{' '}
                {Math.max(1, pagination.totalPages)} ({pagination.total} catatan
                dalam cakupan)
              </span>
            ) : (
              <span>Memuat halaman {page}…</span>
            )}
            {requestId && (
              <span className="font-mono">ID permintaan: {requestId}</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canGoPrev}
              onClick={() => onPageChange(page - 1)}
            >
              <ChevronLeft aria-hidden="true" size={14} />
              Sebelumnya
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canGoNext}
              onClick={() => onPageChange(page + 1)}
            >
              Berikutnya
              <ChevronRight aria-hidden="true" size={14} />
            </Button>
          </div>
        </CardFooter>
      </Card>
    </section>
  )
}
