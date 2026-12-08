import {
  AlertCircle,
  Clock,
  Layers,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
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
import type { ShadowSummaryData } from '../api/shadow'
import type { ShadowSummaryStatus } from '../hooks/use-shadow-summary'
import {
  formatLagSeconds,
  formatShadowTimestampWib,
} from '../schemas/shadow-filters'
import { ShadowCoverageBadge } from './ShadowBadges'

export interface ShadowSummarySectionProps {
  status: ShadowSummaryStatus
  data: ShadowSummaryData | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  onReload: () => Promise<void>
}

export function ShadowSummarySection({
  status,
  data,
  requestId,
  errorCode,
  errorMessage,
  onReload,
}: ShadowSummarySectionProps) {
  if (status === 'loading' || status === 'idle') {
    return (
      <Card>
        <CardContent className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
          <Loader2 aria-hidden="true" size={16} className="animate-spin" />
          Memuat ringkasan dan cakupan monitoring shadow…
        </CardContent>
      </Card>
    )
  }

  if (status === 'forbidden') {
    return (
      <Alert
        variant="destructive"
        className="border-destructive/30 bg-destructive/5"
      >
        <ShieldAlert aria-hidden="true" />
        <AlertTitle>
          Akses Monitoring Shadow Ditolak
          {errorCode ? ` (${errorCode})` : ''}
        </AlertTitle>
        <AlertDescription>
          <p>
            {errorMessage ??
              'Monitoring shadow memerlukan permission shadow:monitor serta cakupan penuh (PUTRA, PUTRI, dan seluruh asrama terdaftar).'}
          </p>
          {requestId && (
            <p className="mt-1 font-mono text-xs opacity-90">
              ID permintaan: {requestId}
            </p>
          )}
        </AlertDescription>
      </Alert>
    )
  }

  if (status === 'error' || !data) {
    return (
      <Alert
        variant="destructive"
        className="border-destructive/30 bg-destructive/5"
      >
        <AlertCircle aria-hidden="true" />
        <AlertTitle>
          Gagal Memuat Ringkasan Shadow
          {errorCode ? ` (${errorCode})` : ''}
        </AlertTitle>
        <AlertDescription className="space-y-2">
          <p>
            {errorMessage ??
              'Terjadi gangguan saat memuat ringkasan monitoring shadow.'}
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
    )
  }

  return (
    <div className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Total Event Diterima</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {data.totals.total}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Menunggu: <strong>{data.totals.pending}</strong> · Diproses:{' '}
            <strong>{data.totals.processing}</strong> · Berhasil:{' '}
            <strong>{data.totals.succeeded}</strong> · Gagal:{' '}
            <strong className="text-destructive">{data.totals.failed}</strong>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Hasil Perbandingan Bisnis</CardDescription>
            <CardTitle className="text-2xl tabular-nums">
              {data.comparisons.matched} Cocok
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Berbeda:{' '}
            <strong className="text-destructive">
              {data.comparisons.mismatched}
            </strong>{' '}
            · Disepakati: <strong>{data.comparisons.intentionalDiff}</strong> ·
            Belum dibandingkan: <strong>{data.comparisons.uncompared}</strong>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription className="flex items-center gap-1">
              <Clock aria-hidden="true" size={12} />
              Lag / Umur Event Tertua
            </CardDescription>
            <CardTitle className="text-base">
              {formatLagSeconds(data.oldestPendingAgeSeconds)}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Tertua tertunda: {formatShadowTimestampWib(data.oldestPendingAt)}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardDescription>Snapshot &amp; Proses Terakhir</CardDescription>
            <CardTitle className="truncate font-mono text-sm">
              {data.latestSourceSnapshotId ?? 'Belum ada snapshot'}
            </CardTitle>
          </CardHeader>
          <CardContent className="text-xs text-muted-foreground">
            Terakhir diproses: {formatShadowTimestampWib(data.lastProcessedAt)}
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader className="border-b border-border/70">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <Layers aria-hidden="true" size={16} className="text-primary" />
              Cakupan &amp; Perbandingan Per Domain
            </CardTitle>
            <CardDescription>
              Membedakan domain yang sudah ditangkap, sebagian/pilot, dan belum
              ditangkap. Keberhasilan eksekusi tidak otomatis berarti hasil
              bisnis cocok.
            </CardDescription>
          </div>
          <CardAction>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => void onReload()}
            >
              <RefreshCw aria-hidden="true" size={14} />
              Muat Ulang
            </Button>
          </CardAction>
        </CardHeader>
        <CardContent className="pt-4">
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Domain</TableHead>
                  <TableHead>Cakupan</TableHead>
                  <TableHead>Snapshot</TableHead>
                  <TableHead className="text-right">Event</TableHead>
                  <TableHead className="text-right">Gagal</TableHead>
                  <TableHead className="text-right">Cocok / Beda</TableHead>
                  <TableHead>Keterangan</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.domains.map((dom) => (
                  <TableRow key={dom.domain}>
                    <TableCell className="font-mono text-xs font-medium">
                      {dom.domain}
                    </TableCell>
                    <TableCell>
                      <ShadowCoverageBadge state={dom.coverageState} />
                    </TableCell>
                    <TableCell className="font-mono text-xs text-muted-foreground">
                      {dom.sourceSnapshotId ?? '—'}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {dom.totalEvents}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {dom.failed > 0 ? (
                        <span className="font-semibold text-destructive">
                          {dom.failed}
                        </span>
                      ) : (
                        0
                      )}
                    </TableCell>
                    <TableCell className="text-right tabular-nums">
                      {dom.matched} /{' '}
                      <span
                        className={
                          dom.mismatched > 0
                            ? 'font-semibold text-destructive'
                            : undefined
                        }
                      >
                        {dom.mismatched}
                      </span>
                    </TableCell>
                    <TableCell className="max-w-xs text-xs text-muted-foreground">
                      {dom.notes}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </CardContent>
      </Card>
    </div>
  )
}
