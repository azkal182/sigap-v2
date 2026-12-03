import {
  Activity,
  AlertCircle,
  ArrowLeft,
  Clock,
  FileSearch,
  Fingerprint,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
  Target,
  User,
} from 'lucide-react'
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
import type { AuditEvent } from '../api/audit'
import type { AuditDetailStatus } from '../hooks/use-audit-event-detail'
import { formatOccurredAtJakarta } from '../schemas/audit-filters'
import { AuditOutcomeBadge, AuditSourceBadge } from './AuditBadges'

export interface AuditEventDetailPanelProps {
  status: AuditDetailStatus
  event: AuditEvent | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  onRetry: () => Promise<void>
}

export function AuditEventDetailPanel({
  status,
  event,
  requestId,
  errorCode,
  errorMessage,
  onRetry,
}: AuditEventDetailPanelProps) {
  if (status === 'loading') {
    return (
      <section aria-label="Detail event audit aktivitas">
        <Card className="shadow-xs">
          <CardContent className="flex flex-col items-center justify-center gap-2.5 py-14 text-center">
            <Loader2
              aria-hidden="true"
              className="animate-spin text-primary"
              size={24}
            />
            <p role="status" aria-live="polite" className="text-sm font-medium">
              Memuat detail event audit…
            </p>
            <p className="text-xs text-muted-foreground">
              Memverifikasi hak akses audit dan mengambil metadata aman event.
            </p>
          </CardContent>
        </Card>
      </section>
    )
  }

  if (status === 'forbidden') {
    return (
      <section aria-label="Detail event audit aktivitas">
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <ShieldAlert aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Akses Detail Audit Ditolak</CardTitle>
                  <Badge variant="destructive">
                    {errorCode ?? 'FORBIDDEN'}
                  </Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Detail audit memerlukan izin{' '}
                  <code className="font-mono">audit:view</code>, kedua kelompok
                  (Putra &amp; Putri), serta seluruh asrama yang terdaftar.
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Link
                to="/admin/audit-events"
                className={buttonVariants({ size: 'sm', variant: 'outline' })}
              >
                <ArrowLeft aria-hidden="true" size={14} />
                Kembali ke Daftar
              </Link>
            </CardAction>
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

  if (status === 'not-found') {
    return (
      <section aria-label="Detail event audit aktivitas">
        <Card className="shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                <FileSearch aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Event Audit Tidak Ditemukan</CardTitle>
                  <Badge variant="outline">{errorCode ?? 'NOT_FOUND'}</Badge>
                </div>
                <CardDescription className="mt-0.5">
                  ID event audit tidak ditemukan atau tidak valid.
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Link
                to="/admin/audit-events"
                className={buttonVariants({ size: 'sm', variant: 'outline' })}
              >
                <ArrowLeft aria-hidden="true" size={14} />
                Kembali ke Daftar
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Alert className="bg-muted/30">
              <AlertCircle aria-hidden="true" />
              <AlertTitle>Catatan Tidak Tersedia</AlertTitle>
              <AlertDescription>
                <p>{errorMessage ?? 'Data event audit tidak ditemukan.'}</p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs text-muted-foreground">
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

  if (status === 'error' || !event) {
    return (
      <section aria-label="Detail event audit aktivitas">
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <CardTitle>Gagal Memuat Detail Event Audit</CardTitle>
            <CardAction className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void onRetry()}
              >
                <RefreshCw aria-hidden="true" size={14} />
                Coba lagi
              </Button>
              <Link
                to="/admin/audit-events"
                className={buttonVariants({ size: 'sm', variant: 'ghost' })}
              >
                <ArrowLeft aria-hidden="true" size={14} />
                Daftar Audit
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>{errorCode ?? 'SERVICE_UNAVAILABLE'}</AlertTitle>
              <AlertDescription>
                <p>{errorMessage ?? 'Layanan belum tersedia.'}</p>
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
    <section aria-label="Detail event audit aktivitas" className="space-y-5">
      <div>
        <Link
          to="/admin/audit-events"
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          <ArrowLeft aria-hidden="true" size={14} />
          Kembali ke Daftar Audit
        </Link>
      </div>

      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-5">
          <div className="flex items-center gap-3.5">
            <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Activity aria-hidden="true" size={20} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="font-mono text-lg font-semibold">
                  {event.action}
                </CardTitle>
                <AuditSourceBadge source={event.source} />
                <AuditOutcomeBadge outcome={event.outcome} />
              </div>
              <CardDescription className="mt-1 text-xs">
                Terjadi pada {formatOccurredAtJakarta(event.occurredAt)}
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-5 pt-4">
          <dl className="grid gap-3.5 sm:grid-cols-2">
            <div className="rounded-xl border border-border/80 bg-muted/35 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Fingerprint aria-hidden="true" size={14} />
                <span>ID Event Audit</span>
              </dt>
              <dd className="mt-1.5 break-all font-mono text-xs font-semibold text-foreground">
                {event.id}
              </dd>
            </div>

            <div className="rounded-xl border border-border/80 bg-muted/35 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Clock aria-hidden="true" size={14} />
                <span>Waktu Kejadian (WIB / UTC)</span>
              </dt>
              <dd className="mt-1.5 text-xs font-semibold text-foreground">
                <div>{formatOccurredAtJakarta(event.occurredAt)}</div>
                <div className="mt-0.5 font-mono text-[11px] font-normal text-muted-foreground">
                  {event.occurredAt}
                </div>
              </dd>
            </div>

            <div className="rounded-xl border border-border/80 bg-muted/35 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <User aria-hidden="true" size={14} />
                <span>ID Aktor</span>
              </dt>
              <dd className="mt-1.5 break-all font-mono text-xs font-semibold text-foreground">
                {event.actorId ?? 'Anonim / tidak diketahui'}
              </dd>
            </div>

            <div className="rounded-xl border border-border/80 bg-muted/35 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Target aria-hidden="true" size={14} />
                <span>ID Target</span>
              </dt>
              <dd className="mt-1.5 break-all font-mono text-xs font-semibold text-foreground">
                {event.targetId ?? 'Tidak dicatat pada sumber event ini'}
              </dd>
            </div>

            <div className="rounded-xl border border-border/80 bg-muted/35 p-4 sm:col-span-2">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Fingerprint aria-hidden="true" size={14} />
                <span>ID Permintaan Asal Event (Request ID)</span>
              </dt>
              <dd className="mt-1.5 break-all font-mono text-xs font-semibold text-foreground">
                {event.requestId}
              </dd>
            </div>
          </dl>

          <Alert className="bg-muted/30">
            <Info aria-hidden="true" />
            <AlertTitle>Metadata Aman</AlertTitle>
            <AlertDescription>
              Rincian internal (<code className="font-mono text-xs">details</code>
              ), kredensial, dan data UKS tidak dikembalikan oleh endpoint audit
              ini. Pembacaan detail ini ikut dicatat sebagai{' '}
              <code className="font-mono text-xs">audit.detail</code>.
            </AlertDescription>
          </Alert>
        </CardContent>

        {requestId && (
          <CardFooter className="text-xs text-muted-foreground">
            <span className="font-mono">
              ID permintaan pembacaan: {requestId}
            </span>
          </CardFooter>
        )}
      </Card>
    </section>
  )
}
