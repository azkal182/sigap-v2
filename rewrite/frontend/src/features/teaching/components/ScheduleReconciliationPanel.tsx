import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
} from 'lucide-react'
import { useEffect, useState } from 'react'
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
import type { ApiPaginationMeta } from '@/lib/api-client'
import type { ScheduleReconciliationItem } from '../api/teaching'
import type { ScheduleReconciliationStatus } from '../hooks/use-schedule-reconciliation'
import {
  formatScheduleTimestamp,
  teachingSearchFormSchema,
  type ScheduleDisplayZone,
  type SearchOnlyFormValues,
} from '../schemas/teaching-schemas'

export interface ScheduleReconciliationPanelProps {
  status: ScheduleReconciliationStatus
  items: ScheduleReconciliationItem[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  page: number
  search: string
  onPageChange: (page: number) => void
  onApplySearch: (search: string) => void
  onResetSearch: () => void
  onRetry: () => Promise<void>
}

export function ScheduleReconciliationPanel({
  status,
  items,
  pagination,
  requestId,
  errorCode,
  errorMessage,
  page,
  search,
  onPageChange,
  onApplySearch,
  onResetSearch,
  onRetry,
}: ScheduleReconciliationPanelProps) {
  const [displayZone, setDisplayZone] = useState<ScheduleDisplayZone>('WIB')

  const searchForm = useForm<SearchOnlyFormValues>({
    resolver: zodResolver(teachingSearchFormSchema),
    defaultValues: { search },
  })

  useEffect(() => {
    searchForm.reset({ search })
  }, [search, searchForm])

  const hasActiveSearch = Boolean(search)

  return (
    <div className="space-y-4">
      <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100">
        <Info aria-hidden="true" className="text-amber-600" />
        <AlertTitle>
          Daftar Anomali Jadwal &amp; Data Legacy (Read-Only)
        </AlertTitle>
        <AlertDescription className="space-y-1">
          <p>
            Halaman ini menampilkan jadwal yang memiliki{' '}
            <strong>interval tanggal terbalik</strong> (
            <code>invalidInterval</code>) atau{' '}
            <strong>jadwal aktif yang saling bertabrakan</strong> (
            <code>overlappingScheduleIds</code>).
          </p>
          <p>
            Jadwal legacy menggunakan basis <code>LEGACY_UTC</code> (akhiran{' '}
            <code>Z</code>) dan tidak dikoreksi otomatis oleh sistem. Status{' '}
            <code>active=true</code> tidak otomatis berarti jadwal berlaku saat
            ini.
          </p>
        </AlertDescription>
      </Alert>

      <Card>
        <CardHeader className="border-b border-border/70">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <AlertTriangle
                aria-hidden="true"
                size={16}
                className="text-amber-600"
              />
              Jadwal Perlu Rekonsiliasi
            </CardTitle>
            <CardDescription>
              {status === 'ready'
                ? `${pagination.total} jadwal terdeteksi memerlukan tinjauan rekonsiliasi`
                : 'Memuat daftar rekonsiliasi jadwal'}
            </CardDescription>
          </div>
          <CardAction className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Format tampilan waktu rekonsiliasi"
              className="inline-flex rounded-md border border-border bg-muted/40 p-0.5"
            >
              <Button
                type="button"
                size="xs"
                variant={displayZone === 'WIB' ? 'secondary' : 'ghost'}
                onClick={() => setDisplayZone('WIB')}
              >
                WIB
              </Button>
              <Button
                type="button"
                size="xs"
                variant={displayZone === 'UTC' ? 'secondary' : 'ghost'}
                onClick={() => setDisplayZone('UTC')}
              >
                UTC Asli (Z)
              </Button>
            </div>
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
            onSubmit={(e) =>
              void searchForm.handleSubmit((values) =>
                onApplySearch(values.search),
              )(e)
            }
            noValidate
            className="flex flex-col gap-2 sm:flex-row sm:items-end"
          >
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="reconciliation-schedule-search">
                Cari Asrama, Kelas, Mata Pelajaran, atau Pengajar
              </Label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  size={15}
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  id="reconciliation-schedule-search"
                  type="search"
                  placeholder="Cari jadwal bermasalah…"
                  className="pl-9"
                  {...searchForm.register('search')}
                />
              </div>
              {searchForm.formState.errors.search?.message && (
                <p className="text-xs font-medium text-destructive">
                  {searchForm.formState.errors.search.message}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button type="submit" size="sm" variant="secondary">
                <Search aria-hidden="true" size={14} />
                Cari
              </Button>
              {hasActiveSearch && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onResetSearch}
                >
                  <RotateCcw aria-hidden="true" size={14} />
                  Reset
                </Button>
              )}
            </div>
          </form>

          {status === 'loading' || status === 'idle' ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" size={16} className="animate-spin" />
              Memuat daftar rekonsiliasi jadwal…
            </div>
          ) : status === 'forbidden' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>
                Akses Rekonsiliasi Jadwal Ditolak
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {errorMessage ??
                    'Halaman ini hanya tersedia untuk pengguna dengan izin dormitory.schedule:view, mode semua asrama, serta cakupan PUTRA dan PUTRI.'}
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
                Gagal Memuat Rekonsiliasi Jadwal
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  {errorMessage ??
                    'Terjadi gangguan saat memuat rekonsiliasi jadwal.'}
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
                {hasActiveSearch
                  ? 'Tidak ada jadwal rekonsiliasi yang cocok dengan pencarian'
                  : 'Tidak ada anomali jadwal yang perlu direkonsiliasi'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {hasActiveSearch
                  ? 'Coba ubah kata kunci pencarian atau reset filter.'
                  : 'Seluruh jadwal aktif saat ini tidak memiliki interval terbalik maupun tabrakan.'}
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {items.map((item) => {
                const validFromInfo = formatScheduleTimestamp(
                  item.validFrom,
                  item.timeBasis,
                  displayZone,
                )
                const validToInfo = formatScheduleTimestamp(
                  item.validTo,
                  item.timeBasis,
                  displayZone,
                )

                return (
                  <li
                    key={item.id}
                    className="space-y-2.5 rounded-xl border border-amber-500/40 bg-amber-500/5 p-4"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      {item.invalidInterval && (
                        <Badge variant="destructive" className="gap-1">
                          <AlertTriangle aria-hidden="true" size={11} />
                          Interval Terbalik
                        </Badge>
                      )}
                      {item.overlappingScheduleIds.length > 0 && (
                        <Badge
                          variant="outline"
                          className="border-amber-600/50 bg-amber-500/15 text-amber-900 dark:text-amber-200"
                        >
                          Bertabrakan dengan{' '}
                          {item.overlappingScheduleIds.length} jadwal
                        </Badge>
                      )}
                      {item.active ? (
                        <Badge
                          variant="outline"
                          className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        >
                          active=true
                        </Badge>
                      ) : (
                        <Badge variant="secondary">active=false</Badge>
                      )}
                      <Badge
                        variant="outline"
                        className={
                          item.timeBasis === 'LEGACY_UTC'
                            ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                            : 'border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200'
                        }
                      >
                        {item.timeBasis}
                      </Badge>
                    </div>

                    <div className="space-y-0.5">
                      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                        <h3 className="text-sm font-semibold text-foreground">
                          {item.subjectName} — {item.className}
                        </h3>
                        <span className="text-xs text-muted-foreground">
                          · {item.dormitoryName}
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground">
                        Pengajar:{' '}
                        <span className="font-medium text-foreground">
                          {item.teacherName}
                        </span>{' '}
                        · ID Jadwal:{' '}
                        <span className="font-mono text-[11px]">{item.id}</span>
                      </p>
                    </div>

                    <div className="space-y-0.5 text-xs text-muted-foreground">
                      <p>
                        Masa berlaku ({validFromInfo.basisLabel}):{' '}
                        <span className="font-medium text-foreground">
                          {validFromInfo.display}
                        </span>{' '}
                        —{' '}
                        <span className="font-medium text-foreground">
                          {validToInfo.display}
                        </span>
                      </p>
                      {item.timeBasis === 'LEGACY_UTC' && (
                        <p className="font-mono text-[11px]">
                          Sumber UTC (Z): {validFromInfo.rawUtc ?? '—'} s.d.{' '}
                          {validToInfo.rawUtc ?? '—'}
                        </p>
                      )}
                    </div>

                    {item.overlappingScheduleIds.length > 0 && (
                      <div className="rounded-lg border border-amber-500/30 bg-background/80 p-2.5">
                        <p className="text-[11px] font-semibold text-foreground">
                          ID jadwal yang bertabrakan:
                        </p>
                        <div className="mt-1.5 flex flex-wrap gap-1.5">
                          {item.overlappingScheduleIds.map((overlapId) => (
                            <Badge
                              key={overlapId}
                              variant="outline"
                              className="font-mono text-[11px]"
                            >
                              {overlapId}
                            </Badge>
                          ))}
                        </div>
                      </div>
                    )}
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
              {pagination.total} jadwal bermasalah)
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
