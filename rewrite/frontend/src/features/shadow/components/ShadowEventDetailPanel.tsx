import {
  AlertCircle,
  CheckCircle2,
  Info,
  Loader2,
  RefreshCw,
  RotateCw,
  ShieldAlert,
} from 'lucide-react'
import { useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import { ApiClientError } from '@/lib/api-client'
import { retryShadowEvent, type ShadowEventItem } from '../api/shadow'
import type { ShadowEventDetailStatus } from '../hooks/use-shadow-event-detail'
import { formatShadowTimestampWib } from '../schemas/shadow-filters'
import {
  ShadowComparisonStatusBadge,
  ShadowExecutionStatusBadge,
} from './ShadowBadges'

export interface ShadowEventDetailPanelProps {
  eventId: string
  status: ShadowEventDetailStatus
  data: ShadowEventItem | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  onReload: () => Promise<void>
  onUnauthenticated: () => void
}

export function ShadowEventDetailPanel({
  eventId,
  status,
  data,
  requestId,
  errorCode,
  errorMessage,
  onReload,
  onUnauthenticated,
}: ShadowEventDetailPanelProps) {
  const [isRetrying, setIsRetrying] = useState(false)
  const [retryFeedback, setRetryFeedback] = useState<{
    kind: 'success' | 'error'
    title: string
    message: string
    requestId?: string | null
  } | null>(null)

  const handleRetry = async () => {
    if (!data || data.status !== 'FAILED' || isRetrying) return
    setIsRetrying(true)
    setRetryFeedback(null)
    try {
      const res = await retryShadowEvent(data.id)
      setRetryFeedback({
        kind: 'success',
        title: 'Event Dijadwalkan Ulang ke Antrean PENDING',
        message:
          'Event shadow gagal telah dijadwalkan ulang untuk diproses pada target terisolasi tanpa memengaruhi sistem produksi.',
        requestId: res.meta.requestId || null,
      })
      await onReload()
    } catch (error) {
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        if (error.status === 409) {
          setRetryFeedback({
            kind: 'error',
            title: 'Event Tidak Dapat Dijadwalkan Ulang (409)',
            message:
              'Status event sudah berubah dan tidak lagi FAILED. Memuat ulang data terbaru.',
            requestId: error.requestId,
          })
          await onReload()
          return
        }
        setRetryFeedback({
          kind: 'error',
          title: 'Gagal Menjadwalkan Ulang Event',
          message: error.message,
          requestId: error.requestId,
        })
      } else {
        setRetryFeedback({
          kind: 'error',
          title: 'Gagal Menjadwalkan Ulang Event',
          message: 'Terjadi gangguan jaringan saat menghubungi server.',
        })
      }
    } finally {
      setIsRetrying(false)
    }
  }

  return (
    <div className="space-y-4">
      {retryFeedback && (
        <Alert
          variant={retryFeedback.kind === 'error' ? 'destructive' : 'default'}
          className={
            retryFeedback.kind === 'success'
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100'
              : undefined
          }
        >
          {retryFeedback.kind === 'success' ? (
            <CheckCircle2 aria-hidden="true" className="text-emerald-600" />
          ) : (
            <AlertCircle aria-hidden="true" />
          )}
          <AlertTitle>{retryFeedback.title}</AlertTitle>
          <AlertDescription>
            <p>{retryFeedback.message}</p>
            {retryFeedback.requestId && (
              <p className="mt-1 font-mono text-xs opacity-90">
                ID permintaan: {retryFeedback.requestId}
              </p>
            )}
          </AlertDescription>
        </Alert>
      )}

      <Card>
        <CardHeader className="border-b border-border/70">
          <div className="min-w-0">
            <CardTitle className="text-base">
              Detail Event Eksekusi Shadow
            </CardTitle>
            <CardDescription className="font-mono text-xs">
              ID Event: {eventId}
            </CardDescription>
          </div>
          <CardAction>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={status === 'loading' || isRetrying}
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
          {status === 'loading' || status === 'idle' ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" size={16} className="animate-spin" />
              Memuat detail event shadow…
            </div>
          ) : status === 'forbidden' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>
                Akses Detail Event Ditolak
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {errorMessage ??
                    'Diperlukan permission shadow:monitor dan cakupan penuh.'}
                </p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          ) : status === 'not-found' ? (
            <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100">
              <Info aria-hidden="true" className="text-amber-600" />
              <AlertTitle>Event Shadow Tidak Ditemukan</AlertTitle>
              <AlertDescription>
                <p>
                  Event dengan ID tersebut tidak tercatat pada penyimpanan
                  monitoring shadow.
                </p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          ) : status === 'error' || !data ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>
                Gagal Memuat Detail Event
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  {errorMessage ??
                    'Terjadi gangguan layanan saat memuat detail event shadow.'}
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
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-2">
                <ShadowExecutionStatusBadge status={data.status} />
                <ShadowComparisonStatusBadge status={data.comparisonStatus} />
              </div>

              <dl className="grid gap-3 rounded-xl border border-border/70 bg-muted/15 p-4 text-xs sm:grid-cols-2">
                <div>
                  <dt className="text-muted-foreground">Domain</dt>
                  <dd className="mt-0.5 font-mono font-semibold">
                    {data.domain}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Jenis Event</dt>
                  <dd className="mt-0.5 font-mono font-semibold">
                    {data.eventType}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Snapshot Sumber</dt>
                  <dd className="mt-0.5 font-mono">{data.sourceSnapshotId}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Versi Sumber</dt>
                  <dd className="mt-0.5 font-mono">{data.sourceVersion}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Jumlah Percobaan</dt>
                  <dd className="mt-0.5 font-semibold tabular-nums">
                    {data.attempts}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Worker</dt>
                  <dd className="mt-0.5 font-mono">{data.workerId ?? '—'}</dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    Jumlah Diperiksa / Berbeda
                  </dt>
                  <dd className="mt-0.5 font-semibold tabular-nums">
                    {data.comparedCount} diperiksa · {data.mismatchCount}{' '}
                    berbeda
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Waktu Terjadi (WIB)</dt>
                  <dd className="mt-0.5">
                    {formatShadowTimestampWib(data.occurredAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    Waktu Diterima (WIB)
                  </dt>
                  <dd className="mt-0.5">
                    {formatShadowTimestampWib(data.receivedAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    Waktu Diproses (WIB)
                  </dt>
                  <dd className="mt-0.5">
                    {formatShadowTimestampWib(data.processedAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">
                    Jadwal Retry Berikutnya
                  </dt>
                  <dd className="mt-0.5">
                    {formatShadowTimestampWib(data.nextRetryAt)}
                  </dd>
                </div>
                <div>
                  <dt className="text-muted-foreground">Kode Error Aman</dt>
                  <dd className="mt-0.5 font-mono text-destructive">
                    {data.errorCode ?? '—'}
                  </dd>
                </div>
                {data.errorSummary && (
                  <div className="sm:col-span-2">
                    <dt className="text-muted-foreground">
                      Ringkasan Kesalahan (Tersanitasi)
                    </dt>
                    <dd className="mt-0.5 text-foreground">
                      {data.errorSummary}
                    </dd>
                  </div>
                )}
              </dl>

              <Alert className="border-sky-500/30 bg-sky-500/5 text-foreground">
                <Info aria-hidden="true" className="text-sky-600" />
                <AlertTitle>Batas Metadata Aman</AlertTitle>
                <AlertDescription>
                  Tampilan ini hanya memuat metadata operasional shadow tanpa
                  payload mentah, kredensial, data pribadi santri, atau keluhan
                  medis UKS. Seluruh akses ke halaman ini tercatat di log audit.
                </AlertDescription>
              </Alert>
            </div>
          )}
        </CardContent>

        {status === 'ready' && data && data.status === 'FAILED' && (
          <CardFooter className="flex flex-wrap items-center justify-between gap-3 border-t border-border/70">
            <p className="text-xs text-muted-foreground">
              Event berstatus <strong>FAILED</strong> dapat dijadwalkan ulang ke{' '}
              <code>PENDING</code> untuk diuji ulang pada target shadow
              terisolasi.
            </p>
            <Button
              type="button"
              size="sm"
              disabled={isRetrying}
              onClick={() => void handleRetry()}
            >
              {isRetrying ? (
                <>
                  <Loader2
                    aria-hidden="true"
                    size={14}
                    className="animate-spin"
                  />
                  Menjadwalkan Ulang…
                </>
              ) : (
                <>
                  <RotateCw aria-hidden="true" size={14} />
                  Jadwalkan Retry Event
                </>
              )}
            </Button>
          </CardFooter>
        )}
      </Card>
    </div>
  )
}
