import {
  Activity,
  AlertCircle,
  CheckCircle2,
  Database,
  RefreshCw,
} from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useServiceReadiness } from '../hooks/use-service-readiness'

export interface ServiceStatusCardProps {
  compact?: boolean
}

export function ServiceStatusCard({ compact = false }: ServiceStatusCardProps) {
  const { status, message, requestId, errorCode, retry } = useServiceReadiness()

  const dotClass =
    status === 'ready'
      ? 'bg-emerald-600'
      : status === 'unavailable'
        ? 'bg-destructive'
        : 'animate-pulse bg-amber-500'

  if (compact) {
    return (
      <section
        aria-label="Status layanan"
        className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/40 px-3.5 py-2 text-xs text-muted-foreground"
      >
        <div className="flex min-w-0 items-center gap-2">
          <span
            aria-hidden="true"
            className={`inline-block size-2 shrink-0 rounded-full ${dotClass}`}
          />
          <span
            role="status"
            aria-live="polite"
            className="truncate font-medium text-foreground/90"
          >
            {message}
          </span>
          {errorCode && (
            <span className="rounded bg-destructive/10 px-1.5 py-0.5 font-mono text-[10px] text-destructive">
              {errorCode}
            </span>
          )}
        </div>
        <div className="flex items-center gap-2">
          {requestId && (
            <span
              className="hidden max-w-44 truncate font-mono text-[11px] sm:inline"
              title={requestId}
            >
              ID permintaan: {requestId}
            </span>
          )}
          {status === 'unavailable' && (
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => void retry()}
            >
              <RefreshCw aria-hidden="true" className="size-3" />
              Coba lagi
            </Button>
          )}
        </div>
      </section>
    )
  }

  const StatusIcon =
    status === 'ready'
      ? CheckCircle2
      : status === 'unavailable'
        ? AlertCircle
        : Activity

  const badgeVariant =
    status === 'ready'
      ? 'default'
      : status === 'unavailable'
        ? 'destructive'
        : 'secondary'

  const badgeLabel =
    status === 'ready'
      ? 'Aktif'
      : status === 'unavailable'
        ? 'Gangguan'
        : 'Memeriksa'

  const iconTone =
    status === 'ready'
      ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30 dark:text-emerald-300'
      : status === 'unavailable'
        ? 'bg-destructive/10 text-destructive border-destructive/20'
        : 'bg-muted text-muted-foreground border-border'

  return (
    <section aria-label="Status layanan" className="w-full">
      <Card className="shadow-xs">
        <CardHeader className="border-b border-border/70">
          <div className="flex items-start gap-3">
            <div
              className={`flex size-9 shrink-0 items-center justify-center rounded-lg border ${iconTone}`}
            >
              <StatusIcon aria-hidden="true" size={18} />
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-sm font-semibold">
                  Konektivitas Layanan & Database
                </CardTitle>
                <Badge variant={badgeVariant}>{badgeLabel}</Badge>
              </div>
              <CardDescription className="mt-0.5 text-xs">
                Pemeriksaan kesiapan endpoint operasional{' '}
                <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                  /health/ready
                </code>
              </CardDescription>
            </div>
          </div>
          {status === 'unavailable' && (
            <CardAction>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void retry()}
              >
                <RefreshCw aria-hidden="true" size={14} />
                Coba lagi
              </Button>
            </CardAction>
          )}
        </CardHeader>

        <CardContent className="grid gap-3 pt-1 sm:grid-cols-3">
          <div className="rounded-lg border border-border/80 bg-muted/30 px-3 py-2.5">
            <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              Status Saat Ini
            </p>
            <p
              role="status"
              aria-live="polite"
              className="mt-1 flex items-center gap-2 text-sm font-semibold text-foreground"
            >
              <span
                aria-hidden="true"
                className={`inline-block size-2 rounded-full ${
                  status === 'ready'
                    ? 'bg-emerald-600'
                    : status === 'unavailable'
                      ? 'bg-destructive'
                      : 'animate-pulse bg-amber-500'
                }`}
              />
              {message}
            </p>
          </div>

          <div className="rounded-lg border border-border/80 bg-muted/30 px-3 py-2.5">
            <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              Target Pemeriksaan
            </p>
            <p className="mt-1 flex items-center gap-1.5 text-xs font-medium text-foreground">
              <Database
                aria-hidden="true"
                size={13}
                className="text-muted-foreground"
              />
              <span>PostgreSQL & HTTP Gateway</span>
            </p>
            {errorCode && (
              <p className="mt-0.5 font-mono text-[11px] text-destructive">
                Kode: {errorCode}
              </p>
            )}
          </div>

          <div className="rounded-lg border border-border/80 bg-muted/30 px-3 py-2.5">
            <p className="text-[11px] font-medium tracking-wide text-muted-foreground uppercase">
              Korelasi Diagnostik
            </p>
            {requestId ? (
              <p
                className="mt-1 truncate font-mono text-xs text-foreground"
                title={requestId}
              >
                ID permintaan: {requestId}
              </p>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">
                Menunggu respons server…
              </p>
            )}
          </div>
        </CardContent>
      </Card>
    </section>
  )
}
