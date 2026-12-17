import { zodResolver } from '@hookform/resolvers/zod'
import {
  Activity,
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
  Filter,
  Loader2,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SlidersHorizontal,
} from 'lucide-react'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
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
import type { AuditEvent } from '../api/audit'
import type {
  AuditListFilters,
  AuditListStatus,
} from '../hooks/use-audit-events-list'
import {
  AUDIT_OUTCOME_LABELS,
  AUDIT_OUTCOME_OPTIONS,
  AUDIT_PAGE_SIZE_OPTIONS,
  auditFilterFormSchema,
  formatOccurredAtJakarta,
  type AuditFilterFormValues,
} from '../schemas/audit-filters'
import { AuditOutcomeBadge, AuditSourceBadge } from './AuditBadges'

export interface AuditEventsListPanelProps {
  status: AuditListStatus
  events: AuditEvent[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  page: number
  filters: AuditListFilters
  onPageChange: (page: number) => void
  onApplyFilters: (filters: AuditListFilters) => void
  onResetFilters: () => void
  onRetry: () => Promise<void>
}

export function AuditEventsListPanel({
  status,
  events,
  pagination,
  requestId,
  errorCode,
  errorMessage,
  page,
  filters,
  onPageChange,
  onApplyFilters,
  onResetFilters,
  onRetry,
}: AuditEventsListPanelProps) {
  const {
    register,
    handleSubmit,
    reset,
    control,
    setValue,
    formState: { errors },
  } = useForm<AuditFilterFormValues>({
    resolver: zodResolver(auditFilterFormSchema),
    defaultValues: {
      actorId: filters.actorId,
      targetId: filters.targetId,
      action: filters.action,
      outcome: filters.outcome,
      from: filters.from,
      to: filters.to,
      limit: String(filters.limit) as AuditFilterFormValues['limit'],
    },
  })

  const outcomeValue = useWatch({ control, name: 'outcome' }) ?? ''
  const limitValue = useWatch({ control, name: 'limit' }) ?? '25'
  const [advancedOpen, setAdvancedOpen] = useState(
    () =>
      filters.actorId.length > 0 ||
      filters.targetId.length > 0 ||
      filters.limit !== 25,
  )

  const hasAdvancedActive =
    filters.actorId.length > 0 ||
    filters.targetId.length > 0 ||
    filters.limit !== 25
  const showAdvanced =
    advancedOpen ||
    hasAdvancedActive ||
    Boolean(errors.actorId) ||
    Boolean(errors.targetId)

  const onSubmit = (values: AuditFilterFormValues) => {
    onApplyFilters({
      actorId: values.actorId.trim(),
      targetId: values.targetId.trim(),
      action: values.action.trim(),
      outcome: values.outcome,
      from: values.from.trim(),
      to: values.to.trim(),
      limit: Number(values.limit),
    })
  }

  const handleReset = () => {
    reset({
      actorId: '',
      targetId: '',
      action: '',
      outcome: '',
      from: '',
      to: '',
      limit: '25',
    })
    onResetFilters()
  }

  const hasActiveFilters =
    filters.actorId.length > 0 ||
    filters.targetId.length > 0 ||
    filters.action.length > 0 ||
    filters.outcome.length > 0 ||
    filters.from.length > 0 ||
    filters.to.length > 0 ||
    filters.limit !== 25

  const canGoPrev = page > 1
  const canGoNext =
    pagination.totalPages > 0 && page < pagination.totalPages

  if (status === 'forbidden') {
    return (
      <section aria-label="Daftar audit aktivitas">
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <ShieldAlert aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Akses Audit Aktivitas Ditolak</CardTitle>
                  <Badge variant="destructive">
                    {errorCode ?? 'FORBIDDEN'}
                  </Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Penelusuran audit memerlukan izin{' '}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                    audit:view
                  </code>
                  , cakupan kedua kelompok (Putra &amp; Putri), serta seluruh
                  asrama yang terdaftar.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>Otorisasi Server Menolak Permintaan</AlertTitle>
              <AlertDescription>
                <p>{errorMessage ?? 'Permintaan tidak dapat diproses.'}</p>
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
    <section aria-label="Daftar audit aktivitas" className="space-y-4">
      <Card className="shadow-sm">
        <CardHeader className="flex flex-col gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Activity aria-hidden="true" size={18} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base font-semibold">
                  Catatan Event Audit
                </CardTitle>
                {status === 'ready' && (
                  <Badge variant="secondary">
                    {pagination.total} Event
                  </Badge>
                )}
              </div>
              <CardDescription className="mt-0.5 text-xs">
                Urutan terbaru (Asia/Jakarta). Setiap pembacaan daftar &amp;
                detail ikut tercatat di log audit.
              </CardDescription>
            </div>
          </div>

          <CardAction className="flex items-center gap-2">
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
          <form
            className="space-y-3 rounded-xl border border-border/80 bg-muted/25 p-3.5"
            onSubmit={(e) => void handleSubmit(onSubmit)(e)}
            noValidate
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-12">
              <div className="space-y-1.5 lg:col-span-3">
                <Label htmlFor="audit-action-filter" className="text-xs">
                  Aksi
                </Label>
                <Input
                  id="audit-action-filter"
                  type="text"
                  placeholder="mis. login, student.list"
                  className="h-9 bg-background font-mono text-xs"
                  aria-invalid={Boolean(errors.action)}
                  aria-describedby={
                    errors.action ? 'audit-action-error' : undefined
                  }
                  disabled={status === 'loading'}
                  {...register('action')}
                />
                {errors.action?.message && (
                  <p
                    id="audit-action-error"
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.action.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5 lg:col-span-2">
                <Label htmlFor="audit-outcome-filter" className="text-xs">
                  Hasil
                </Label>
                <Select
                  value={outcomeValue || '__all__'}
                  onValueChange={(value) => {
                    if (value === null) {
                      return
                    }
                    setValue(
                      'outcome',
                      value === '__all__'
                        ? ''
                        : (value as AuditFilterFormValues['outcome']),
                      { shouldValidate: true },
                    )
                  }}
                  disabled={status === 'loading'}
                >
                  <SelectTrigger
                    id="audit-outcome-filter"
                    className="w-full bg-background data-[size=default]:h-9"
                  >
                    <SelectValue>
                      {outcomeValue
                        ? AUDIT_OUTCOME_LABELS[outcomeValue]
                        : 'Semua Hasil'}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="__all__">Semua Hasil</SelectItem>
                    {AUDIT_OUTCOME_OPTIONS.map((opt) => (
                      <SelectItem key={opt} value={opt}>
                        {AUDIT_OUTCOME_LABELS[opt]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5 lg:col-span-2">
                <Label htmlFor="audit-from-filter" className="text-xs">
                  Dari (WIB)
                </Label>
                <Input
                  id="audit-from-filter"
                  type="date"
                  className="h-9 bg-background"
                  aria-invalid={Boolean(errors.from)}
                  aria-describedby={
                    errors.from ? 'audit-from-error' : undefined
                  }
                  disabled={status === 'loading'}
                  {...register('from')}
                />
                {errors.from?.message && (
                  <p
                    id="audit-from-error"
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.from.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5 lg:col-span-2">
                <Label htmlFor="audit-to-filter" className="text-xs">
                  Sampai (WIB)
                </Label>
                <Input
                  id="audit-to-filter"
                  type="date"
                  className="h-9 bg-background"
                  aria-invalid={Boolean(errors.to)}
                  aria-describedby={errors.to ? 'audit-to-error' : undefined}
                  disabled={status === 'loading'}
                  {...register('to')}
                />
                {errors.to?.message && (
                  <p
                    id="audit-to-error"
                    className="text-xs font-medium text-destructive"
                  >
                    {errors.to.message}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-end gap-2 sm:col-span-2 lg:col-span-3">
                <Button
                  type="submit"
                  size="sm"
                  className="h-9 flex-1"
                  disabled={status === 'loading'}
                >
                  <Filter aria-hidden="true" size={14} />
                  Terapkan
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant={showAdvanced ? 'secondary' : 'outline'}
                  className="h-9"
                  aria-expanded={showAdvanced}
                  onClick={() => setAdvancedOpen((prev) => !prev)}
                >
                  <SlidersHorizontal aria-hidden="true" size={14} />
                  <span className="sr-only sm:not-sr-only">Lanjutan</span>
                </Button>
                {hasActiveFilters && (
                  <Button
                    type="button"
                    variant="outline"
                    size="icon"
                    className="size-9 shrink-0"
                    onClick={handleReset}
                    disabled={status === 'loading'}
                    aria-label="Reset filter audit"
                    title="Reset filter audit"
                  >
                    <RotateCcw aria-hidden="true" size={14} />
                  </Button>
                )}
              </div>
            </div>

            {showAdvanced && (
              <div className="grid gap-3 border-t border-border/60 pt-3 sm:grid-cols-2 lg:grid-cols-12">
                <div className="space-y-1.5 lg:col-span-5">
                  <Label htmlFor="audit-actor-filter" className="text-xs">
                    ID Aktor (UUID)
                  </Label>
                  <Input
                    id="audit-actor-filter"
                    type="text"
                    placeholder="UUID pengguna aktor…"
                    className="h-9 bg-background font-mono text-xs"
                    aria-invalid={Boolean(errors.actorId)}
                    aria-describedby={
                      errors.actorId ? 'audit-actor-error' : undefined
                    }
                    disabled={status === 'loading'}
                    {...register('actorId')}
                  />
                  {errors.actorId?.message && (
                    <p
                      id="audit-actor-error"
                      className="text-xs font-medium text-destructive"
                    >
                      {errors.actorId.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 lg:col-span-5">
                  <Label htmlFor="audit-target-filter" className="text-xs">
                    ID Target (UUID)
                  </Label>
                  <Input
                    id="audit-target-filter"
                    type="text"
                    placeholder="UUID objek target (jika tercatat)…"
                    className="h-9 bg-background font-mono text-xs"
                    aria-invalid={Boolean(errors.targetId)}
                    aria-describedby={
                      errors.targetId ? 'audit-target-error' : undefined
                    }
                    disabled={status === 'loading'}
                    {...register('targetId')}
                  />
                  {errors.targetId?.message && (
                    <p
                      id="audit-target-error"
                      className="text-xs font-medium text-destructive"
                    >
                      {errors.targetId.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 lg:col-span-2">
                  <Label htmlFor="audit-limit-filter" className="text-xs">
                    Baris / Hal.
                  </Label>
                  <Select
                    value={limitValue}
                    onValueChange={(value) => {
                      if (value === null) {
                        return
                      }
                      setValue(
                        'limit',
                        value as AuditFilterFormValues['limit'],
                        {
                          shouldValidate: true,
                        },
                      )
                    }}
                    disabled={status === 'loading'}
                  >
                    <SelectTrigger
                      id="audit-limit-filter"
                      className="w-full bg-background data-[size=default]:h-9"
                    >
                      <SelectValue>{limitValue}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {AUDIT_PAGE_SIZE_OPTIONS.map((size) => (
                        <SelectItem key={size} value={String(size)}>
                          {size}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            )}
          </form>

          {status === 'error' && (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
                <span>Gagal Memuat Catatan Audit</span>
                {errorCode && (
                  <span className="rounded bg-destructive/15 px-1.5 py-0.5 font-mono text-[11px]">
                    {errorCode}
                  </span>
                )}
              </AlertTitle>
              <AlertDescription>
                <p>{errorMessage ?? 'Layanan belum tersedia.'}</p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}

          {status === 'loading' && (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col items-center justify-center gap-2.5 rounded-xl border border-dashed border-border py-12 text-center"
            >
              <Loader2
                aria-hidden="true"
                className="animate-spin text-primary"
                size={24}
              />
              <p className="text-sm font-medium">Memuat catatan audit…</p>
              <p className="text-xs text-muted-foreground">
                Memverifikasi hak akses penuh dan mengambil snapshot event dari
                server.
              </p>
            </div>
          )}

          {status === 'ready' && events.length === 0 && (
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col items-center justify-center gap-2 rounded-xl border border-dashed border-border bg-muted/20 px-4 py-12 text-center"
            >
              <div className="flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground">
                <Activity aria-hidden="true" size={20} />
              </div>
              <h3 className="text-sm font-semibold">
                Tidak ada event audit yang ditemukan
              </h3>
              <p className="max-w-md text-xs leading-relaxed text-muted-foreground">
                {hasActiveFilters
                  ? 'Tidak ada catatan audit yang cocok dengan kombinasi filter yang dipilih.'
                  : 'Belum ada catatan event audit yang tersimpan.'}
              </p>
              {hasActiveFilters && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-2"
                  onClick={handleReset}
                >
                  <RotateCcw aria-hidden="true" size={14} />
                  Tampilkan Semua Event
                </Button>
              )}
            </div>
          )}

          {status === 'ready' && events.length > 0 && (
            <>
              {/* Mobile cards */}
              <div className="space-y-2.5 md:hidden">
                {events.map((event) => (
                  <div
                    key={event.id}
                    className="space-y-2.5 rounded-xl border border-border/80 bg-card p-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <AuditSourceBadge source={event.source} />
                        <AuditOutcomeBadge outcome={event.outcome} />
                      </div>
                      <span className="shrink-0 text-[11px] text-muted-foreground">
                        {formatOccurredAtJakarta(event.occurredAt)}
                      </span>
                    </div>

                    <p className="font-mono text-xs font-semibold break-all text-foreground">
                      {event.action}
                    </p>

                    <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/30 p-2 text-[11px]">
                      <div className="min-w-0">
                        <p className="text-[10px] text-muted-foreground">
                          ID Aktor
                        </p>
                        <p className="truncate font-mono text-foreground">
                          {event.actorId ? (
                            <span title={event.actorId}>
                              {event.actorId.slice(0, 8)}…
                            </span>
                          ) : (
                            <span className="font-sans italic text-muted-foreground">
                              Anonim
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="min-w-0">
                        <p className="text-[10px] text-muted-foreground">
                          ID Target
                        </p>
                        <p className="truncate font-mono text-foreground">
                          {event.targetId ? (
                            <span title={event.targetId}>
                              {event.targetId.slice(0, 8)}…
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </p>
                      </div>
                    </div>

                    <Link
                      to={`/admin/audit-events/${event.id}`}
                      className={`${buttonVariants({
                        size: 'sm',
                        variant: 'outline',
                      })} w-full`}
                    >
                      <Eye aria-hidden="true" size={14} />
                      Lihat Detail
                    </Link>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden overflow-x-auto rounded-xl border border-border md:block">
                <Table>
                  <TableHeader className="bg-muted/45">
                    <TableRow>
                      <TableHead className="whitespace-nowrap">
                        Waktu (WIB)
                      </TableHead>
                      <TableHead>Sumber</TableHead>
                      <TableHead>Aksi</TableHead>
                      <TableHead>Hasil</TableHead>
                      <TableHead>ID Aktor</TableHead>
                      <TableHead>ID Target</TableHead>
                      <TableHead className="text-right">Detail</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {events.map((event) => (
                      <TableRow key={event.id}>
                        <TableCell className="whitespace-nowrap text-xs font-medium text-foreground">
                          {formatOccurredAtJakarta(event.occurredAt)}
                        </TableCell>
                        <TableCell>
                          <AuditSourceBadge source={event.source} />
                        </TableCell>
                        <TableCell className="font-mono text-xs font-medium text-foreground">
                          {event.action}
                        </TableCell>
                        <TableCell>
                          <AuditOutcomeBadge outcome={event.outcome} />
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {event.actorId ? (
                            <span
                              title={event.actorId}
                              className="rounded bg-muted/60 px-1.5 py-0.5"
                            >
                              {event.actorId.slice(0, 8)}…
                            </span>
                          ) : (
                            <span className="font-sans italic">Anonim</span>
                          )}
                        </TableCell>
                        <TableCell className="font-mono text-xs text-muted-foreground">
                          {event.targetId ? (
                            <span
                              title={event.targetId}
                              className="rounded bg-muted/60 px-1.5 py-0.5"
                            >
                              {event.targetId.slice(0, 8)}…
                            </span>
                          ) : (
                            <span>—</span>
                          )}
                        </TableCell>
                        <TableCell className="text-right">
                          <Link
                            to={`/admin/audit-events/${event.id}`}
                            className={buttonVariants({
                              size: 'xs',
                              variant: 'outline',
                            })}
                          >
                            <Eye aria-hidden="true" size={13} />
                            Detail
                          </Link>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            </>
          )}
        </CardContent>

        <CardFooter className="flex flex-col items-stretch justify-between gap-3 border-t border-border/60 pt-4 sm:flex-row sm:items-center">
          <div className="text-xs text-muted-foreground">
            {status === 'loading' ? (
              <p>Memuat halaman {page}…</p>
            ) : status === 'ready' ? (
              <p>
                Halaman{' '}
                <strong className="text-foreground">
                  {pagination.totalPages === 0 ? 0 : pagination.page}
                </strong>{' '}
                dari{' '}
                <strong className="text-foreground">
                  {pagination.totalPages}
                </strong>{' '}
                • {pagination.total} event
              </p>
            ) : (
              <p>Metadata halaman tidak tersedia.</p>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="flex-1 sm:flex-none"
              disabled={!canGoPrev || status === 'loading'}
              onClick={() => onPageChange(page - 1)}
            >
              <ChevronLeft aria-hidden="true" size={15} />
              Sebelumnya
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="flex-1 sm:flex-none"
              disabled={!canGoNext || status === 'loading'}
              onClick={() => onPageChange(page + 1)}
            >
              Berikutnya
              <ChevronRight aria-hidden="true" size={15} />
            </Button>
          </div>
        </CardFooter>
      </Card>
    </section>
  )
}
