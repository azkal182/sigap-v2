import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
  Filter,
  Loader2,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
} from 'lucide-react'
import { useState } from 'react'
import { Controller, useForm } from 'react-hook-form'
import { Link, useNavigate } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import type { ShadowEventItem } from '../api/shadow'
import type { ShadowEventsListStatus } from '../hooks/use-shadow-events-list'
import {
  formatShadowTimestampWib,
  SHADOW_COMPARISON_STATUS_LABELS,
  SHADOW_EXECUTION_STATUS_LABELS,
  SHADOW_PAGE_SIZE_OPTIONS,
  SHADOW_UUID_REGEX,
  shadowEventsFilterSchema,
  type ShadowEventsFilterFormValues,
} from '../schemas/shadow-filters'
import {
  ShadowComparisonStatusBadge,
  ShadowExecutionStatusBadge,
} from './ShadowBadges'

const ALL_VALUE = '__all__'

export interface ShadowEventsListPanelProps {
  status: ShadowEventsListStatus
  items: ShadowEventItem[]
  pagination: ApiPaginationMeta | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  domains: string[]
  filters: ShadowEventsFilterFormValues
  onApplyFilters: (next: ShadowEventsFilterFormValues) => void
  onResetFilters: () => void
  onPageChange: (page: number) => void
  onReload: () => Promise<void>
}

export function ShadowEventsListPanel({
  status,
  items,
  pagination,
  requestId,
  errorCode,
  errorMessage,
  domains,
  filters,
  onApplyFilters,
  onResetFilters,
  onPageChange,
  onReload,
}: ShadowEventsListPanelProps) {
  const navigate = useNavigate()
  const [lookupId, setLookupId] = useState('')
  const [lookupError, setLookupError] = useState<string | null>(null)

  const form = useForm<ShadowEventsFilterFormValues>({
    resolver: zodResolver(shadowEventsFilterSchema),
    values: filters,
  })

  const handleLookup = () => {
    const trimmed = lookupId.trim()
    if (!SHADOW_UUID_REGEX.test(trimmed)) {
      setLookupError('Masukkan UUID event shadow yang valid.')
      return
    }
    setLookupError(null)
    void navigate(`/admin/shadow/events/${encodeURIComponent(trimmed)}`)
  }

  return (
    <Card>
      <CardHeader className="border-b border-border/70">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <Filter aria-hidden="true" size={16} className="text-primary" />
            Daftar &amp; Penelusuran Event Shadow
          </CardTitle>
          <CardDescription>
            Filter berdasarkan domain, status eksekusi, hasil perbandingan, atau
            telusuri langsung melalui UUID event (tanpa payload sensitif atau
            keluhan UKS).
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
        <div className="flex flex-col gap-2 rounded-xl border border-border/70 bg-muted/20 p-3 sm:flex-row sm:items-end">
          <div className="flex-1 space-y-1">
            <Label htmlFor="shadow-event-id-lookup" className="text-xs">
              Telusuri Event via ID (UUID)
            </Label>
            <Input
              id="shadow-event-id-lookup"
              type="text"
              value={lookupId}
              onChange={(e) => {
                setLookupId(e.target.value)
                setLookupError(null)
              }}
              placeholder="00000000-0000-4000-8000-000000008101"
              className="font-mono text-xs"
            />
          </div>
          <Button type="button" size="sm" variant="outline" onClick={handleLookup}>
            <Search aria-hidden="true" size={14} />
            Buka Detail Event
          </Button>
        </div>
        {lookupError && (
          <p className="text-xs font-medium text-destructive">{lookupError}</p>
        )}

        <form
          onSubmit={form.handleSubmit((vals) => onApplyFilters(vals))}
          className="grid gap-3 rounded-xl border border-border/70 bg-muted/15 p-3 sm:grid-cols-2 lg:grid-cols-4"
        >
          <div className="space-y-1">
            <Label htmlFor="shadow-filter-domain" className="text-xs">
              Domain
            </Label>
            <Controller
              control={form.control}
              name="domain"
              render={({ field }) => (
                <Select
                  value={field.value || ALL_VALUE}
                  onValueChange={(v) =>
                    field.onChange(v === ALL_VALUE ? '' : v)
                  }
                >
                  <SelectTrigger id="shadow-filter-domain" className="w-full">
                    <SelectValue placeholder="Semua domain" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_VALUE}>Semua domain</SelectItem>
                    {domains.map((dom) => (
                      <SelectItem key={dom} value={dom}>
                        {dom}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="shadow-filter-status" className="text-xs">
              Status Eksekusi
            </Label>
            <Controller
              control={form.control}
              name="status"
              render={({ field }) => (
                <Select
                  value={field.value || ALL_VALUE}
                  onValueChange={(v) =>
                    field.onChange(v === ALL_VALUE ? '' : v)
                  }
                >
                  <SelectTrigger id="shadow-filter-status" className="w-full">
                    <SelectValue placeholder="Semua status" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_VALUE}>Semua status</SelectItem>
                    {(
                      Object.keys(
                        SHADOW_EXECUTION_STATUS_LABELS,
                      ) as Array<keyof typeof SHADOW_EXECUTION_STATUS_LABELS>
                    ).map((key) => (
                      <SelectItem key={key} value={key}>
                        {SHADOW_EXECUTION_STATUS_LABELS[key]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="shadow-filter-comparison" className="text-xs">
              Hasil Perbandingan
            </Label>
            <Controller
              control={form.control}
              name="comparisonStatus"
              render={({ field }) => (
                <Select
                  value={field.value || ALL_VALUE}
                  onValueChange={(v) =>
                    field.onChange(v === ALL_VALUE ? '' : v)
                  }
                >
                  <SelectTrigger
                    id="shadow-filter-comparison"
                    className="w-full"
                  >
                    <SelectValue placeholder="Semua hasil" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_VALUE}>Semua hasil</SelectItem>
                    {(
                      Object.keys(
                        SHADOW_COMPARISON_STATUS_LABELS,
                      ) as Array<keyof typeof SHADOW_COMPARISON_STATUS_LABELS>
                    ).map((key) => (
                      <SelectItem key={key} value={key}>
                        {SHADOW_COMPARISON_STATUS_LABELS[key]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          <div className="space-y-1">
            <Label htmlFor="shadow-filter-event-type" className="text-xs">
              Jenis Event
            </Label>
            <Input
              id="shadow-filter-event-type"
              placeholder="attendance.submit"
              {...form.register('eventType')}
            />
            {form.formState.errors.eventType && (
              <p className="text-[11px] text-destructive">
                {form.formState.errors.eventType.message}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="shadow-filter-from" className="text-xs">
              Dari Tanggal (WIB)
            </Label>
            <Input
              id="shadow-filter-from"
              type="date"
              {...form.register('from')}
            />
            {form.formState.errors.from && (
              <p className="text-[11px] text-destructive">
                {form.formState.errors.from.message}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="shadow-filter-to" className="text-xs">
              Sampai Tanggal (WIB)
            </Label>
            <Input
              id="shadow-filter-to"
              type="date"
              {...form.register('to')}
            />
            {form.formState.errors.to && (
              <p className="text-[11px] text-destructive">
                {form.formState.errors.to.message}
              </p>
            )}
          </div>

          <div className="space-y-1">
            <Label htmlFor="shadow-filter-limit" className="text-xs">
              Per Halaman
            </Label>
            <Controller
              control={form.control}
              name="limit"
              render={({ field }) => (
                <Select
                  value={String(field.value)}
                  onValueChange={(v) => field.onChange(Number(v))}
                >
                  <SelectTrigger id="shadow-filter-limit" className="w-full">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {SHADOW_PAGE_SIZE_OPTIONS.map((opt) => (
                      <SelectItem key={opt} value={String(opt)}>
                        {opt} baris
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            />
          </div>

          <div className="flex items-end gap-2">
            <Button
              type="submit"
              size="sm"
              disabled={status === 'loading'}
              className="flex-1"
            >
              Terapkan Filter
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={status === 'loading'}
              onClick={() => {
                onResetFilters()
              }}
            >
              <RotateCcw aria-hidden="true" size={14} />
              Reset
            </Button>
          </div>
        </form>

        {status === 'loading' || status === 'idle' ? (
          <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
            <Loader2 aria-hidden="true" size={16} className="animate-spin" />
            Memuat daftar event shadow…
          </div>
        ) : status === 'forbidden' ? (
          <Alert
            variant="destructive"
            className="border-destructive/30 bg-destructive/5"
          >
            <ShieldAlert aria-hidden="true" />
            <AlertTitle>
              Akses Daftar Event Shadow Ditolak
              {errorCode ? ` (${errorCode})` : ''}
            </AlertTitle>
            <AlertDescription>
              <p>
                {errorMessage ??
                  'Akun Anda tidak memiliki izin shadow:monitor atau cakupan penuh.'}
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
              Gagal Memuat Event Shadow
              {errorCode ? ` (${errorCode})` : ''}
            </AlertTitle>
            <AlertDescription className="space-y-2">
              <p>
                {errorMessage ??
                  'Terjadi gangguan saat memuat daftar event shadow.'}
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
              Belum ada event shadow yang cocok dengan filter
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              Data event hanya muncul setelah eksekusi worker shadow terisolasi
              tercatat pada tabel monitoring.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Event ID &amp; Jenis</TableHead>
                  <TableHead>Domain</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Perbandingan</TableHead>
                  <TableHead className="text-right">Percobaan</TableHead>
                  <TableHead>Waktu Terjadi (WIB)</TableHead>
                  <TableHead className="text-right">Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {items.map((item) => (
                  <TableRow key={item.id}>
                    <TableCell>
                      <p className="font-mono text-xs font-medium">
                        {item.eventType}
                      </p>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        {item.id}
                      </p>
                      {item.errorCode && (
                        <p className="mt-0.5 font-mono text-[11px] text-destructive">
                          Error: {item.errorCode}
                        </p>
                      )}
                    </TableCell>
                    <TableCell className="font-mono text-xs">
                      {item.domain}
                    </TableCell>
                    <TableCell>
                      <ShadowExecutionStatusBadge status={item.status} />
                    </TableCell>
                    <TableCell>
                      <div className="space-y-1">
                        <ShadowComparisonStatusBadge
                          status={item.comparisonStatus}
                        />
                        {item.comparedCount > 0 && (
                          <p className="text-[11px] text-muted-foreground">
                            {item.comparedCount} diperiksa ·{' '}
                            {item.mismatchCount} berbeda
                          </p>
                        )}
                      </div>
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {item.attempts}
                    </TableCell>
                    <TableCell className="text-xs text-muted-foreground">
                      {formatShadowTimestampWib(item.occurredAt)}
                    </TableCell>
                    <TableCell className="text-right">
                      <Link
                        to={`/admin/shadow/events/${item.id}`}
                        className={buttonVariants({
                          size: 'xs',
                          variant: 'outline',
                        })}
                      >
                        <Eye aria-hidden="true" size={12} />
                        Detail
                      </Link>
                    </TableCell>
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
            Halaman {pagination.page} dari {Math.max(1, pagination.totalPages)}{' '}
            ({pagination.total} event)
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
  )
}
