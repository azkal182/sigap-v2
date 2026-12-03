import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  Info,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
} from 'lucide-react'
import { useForm } from 'react-hook-form'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { ApiPaginationMeta } from '@/lib/api-client'
import type { SksReconciliationItem } from '../api/academic'
import type { SksReconciliationStatus } from '../hooks/use-sks-reconciliation'
import {
  academicSearchFormSchema,
  formatAcademicTime,
  type SearchFilterFormValues,
} from '../schemas/academic-schemas'

export interface SksReconciliationPanelProps {
  status: SksReconciliationStatus
  items: SksReconciliationItem[]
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

export function SksReconciliationPanel({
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
}: SksReconciliationPanelProps) {
  const searchForm = useForm<SearchFilterFormValues>({
    resolver: zodResolver(academicSearchFormSchema),
    defaultValues: { search },
  })

  const handleSubmit = (values: SearchFilterFormValues) => {
    onApplySearch(values.search)
  }

  const handleReset = () => {
    searchForm.reset({ search: '' })
    onResetSearch()
  }

  const canGoPrev = status === 'ready' && page > 1
  const canGoNext =
    status === 'ready' &&
    pagination.totalPages > 0 &&
    page < pagination.totalPages

  if (status === 'forbidden') {
    return (
      <section aria-label="Daftar rekonsiliasi SKS">
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <ShieldAlert aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Akses Rekonsiliasi SKS Ditolak</CardTitle>
                  <Badge variant="destructive">
                    {errorCode ?? 'FORBIDDEN'}
                  </Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Daftar rekonsiliasi SKS hanya tersedia bagi pengguna dengan
                  izin <code className="font-mono">dormitory:view</code>, mode{' '}
                  <strong>Semua Asrama</strong>, dan cakupan kedua kelompok
                  (Putra &amp; Putri).
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Link
                to="/academic/dormitories"
                className={buttonVariants({ size: 'sm', variant: 'outline' })}
              >
                <ArrowLeft aria-hidden="true" size={14} />
                Daftar Asrama
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>Cakupan Tidak Memenuhi Syarat</AlertTitle>
              <AlertDescription>
                <p>{errorMessage ?? 'Akses ditolak oleh server.'}</p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      </section>
    )
  }

  return (
    <section aria-label="Daftar rekonsiliasi SKS" className="space-y-5">
      <div>
        <Link
          to="/academic/dormitories"
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          <ArrowLeft aria-hidden="true" size={14} />
          Kembali ke Struktur Asrama
        </Link>
      </div>

      <Alert className="bg-muted/35">
        <Info aria-hidden="true" />
        <AlertTitle>Catatan Rekonsiliasi SKS Legacy</AlertTitle>
        <AlertDescription>
          SKS dengan interval terbalik, zona waktu sumber tidak diketahui (
          <code>LEGACY_UNKNOWN</code>), tanpa fan, atau tanpa kunci SKS ditahan
          dari pembuatan versi baru. Backend belum menyediakan koreksi otomatis;
          tanggal berzona <code>LEGACY_UNKNOWN</code> ditampilkan apa adanya
          tanpa dianggap UTC.
        </AlertDescription>
      </Alert>

      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-amber-500/15 text-amber-700 dark:text-amber-300">
                <AlertTriangle aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg font-semibold">
                    Antrean Rekonsiliasi SKS
                  </CardTitle>
                  {status === 'ready' && (
                    <Badge variant="secondary">{pagination.total} Item</Badge>
                  )}
                </div>
                <CardDescription>
                  Daftar versi SKS yang memerlukan peninjauan manual sebelum
                  versi lanjutan dibuat.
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
          <form
            className="flex flex-col gap-3 rounded-xl border border-border/80 bg-muted/30 p-3.5 sm:flex-row sm:items-end"
            onSubmit={(e) => void searchForm.handleSubmit(handleSubmit)(e)}
            noValidate
          >
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="sks-reconciliation-search">
                Cari Nama atau Kunci SKS
              </Label>
              <Input
                id="sks-reconciliation-search"
                type="search"
                placeholder="Ketik nama SKS…"
                className="h-9 bg-background"
                disabled={status === 'loading'}
                {...searchForm.register('search')}
              />
              {searchForm.formState.errors.search?.message && (
                <p className="text-xs font-medium text-destructive">
                  {searchForm.formState.errors.search.message}
                </p>
              )}
            </div>
            <div className="flex items-center gap-2">
              <Button type="submit" disabled={status === 'loading'}>
                <Search aria-hidden="true" size={14} />
                Cari
              </Button>
              {search.length > 0 && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={handleReset}
                  disabled={status === 'loading'}
                >
                  <RotateCcw aria-hidden="true" size={14} />
                  Reset
                </Button>
              )}
            </div>
          </form>

          {status === 'error' && (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>{errorCode ?? 'SERVICE_UNAVAILABLE'}</AlertTitle>
              <AlertDescription>
                <p>{errorMessage ?? 'Gagal memuat daftar rekonsiliasi SKS.'}</p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}

          {status === 'loading' || status === 'idle' ? (
            <div className="flex flex-col items-center justify-center gap-2.5 py-14 text-center">
              <Loader2
                aria-hidden="true"
                className="animate-spin text-primary"
                size={24}
              />
              <p
                role="status"
                aria-live="polite"
                className="text-sm font-medium"
              >
                Memuat daftar rekonsiliasi SKS…
              </p>
              <p className="text-xs text-muted-foreground">
                Memuat halaman {page}…
              </p>
            </div>
          ) : status === 'ready' && items.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-12 text-center">
              <p className="text-sm font-medium text-foreground">
                Tidak ada SKS yang menunggu rekonsiliasi
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {search.length > 0
                  ? 'Tidak ditemukan SKS bermasalah yang cocok dengan pencarian Anda.'
                  : 'Seluruh SKS yang tercatat tidak memiliki penanda rekonsiliasi.'}
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {items.map((item) => {
                const start = formatAcademicTime(item.validFrom, item.timeBasis)
                const end = item.validTo
                  ? formatAcademicTime(item.validTo, item.timeBasis)
                  : null

                return (
                  <li
                    key={item.id}
                    className="space-y-2 rounded-xl border border-border/80 bg-card p-4"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-sm font-semibold text-foreground">
                          {item.name}
                        </span>
                        {item.invalidInterval && (
                          <Badge variant="destructive">Interval Terbalik</Badge>
                        )}
                        {item.missingTrack && (
                          <Badge variant="destructive">Tanpa Fan</Badge>
                        )}
                        {item.missingKey && (
                          <Badge variant="secondary">Tanpa Kunci SKS</Badge>
                        )}
                        {start.isLegacyUnknown && (
                          <Badge
                            variant="outline"
                            className="border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-200"
                          >
                            Waktu Sumber (Zona Tidak Diketahui)
                          </Badge>
                        )}
                      </div>

                      <div className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                        <Clock aria-hidden="true" size={12} />
                        <span className="font-mono">{start.text}</span>
                        <span>→</span>
                        <span className="font-mono">
                          {end ? end.text : 'Tanpa akhir'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-x-4 gap-y-1 font-mono text-[11px] text-muted-foreground">
                      <span>ID SKS: {item.id}</span>
                      <span>UUID Fan: {item.trackId ?? 'Tidak terkait'}</span>
                      <span>Kunci SKS: {item.sksKey ?? 'Belum ada'}</span>
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>

        <CardFooter className="flex flex-col justify-between gap-3 border-t border-border/70 pt-4 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {status === 'ready' ? (
              <span>
                Halaman {pagination.page} dari{' '}
                {Math.max(1, pagination.totalPages)} ({pagination.total} item)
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
