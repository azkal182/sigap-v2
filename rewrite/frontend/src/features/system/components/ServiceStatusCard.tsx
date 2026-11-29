import { Activity, AlertCircle, CheckCircle2, RefreshCw } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { useServiceReadiness } from '../hooks/use-service-readiness'

export function ServiceStatusCard() {
  const { status, message, requestId, retry } = useServiceReadiness()

  const StatusIcon =
    status === 'ready'
      ? CheckCircle2
      : status === 'unavailable'
        ? AlertCircle
        : Activity

  return (
    <section
      className="mt-10 rounded-xl border border-border bg-card p-5 text-card-foreground shadow-sm"
      aria-label="Status layanan"
    >
      <div className="flex items-start gap-3">
        <StatusIcon
          aria-hidden="true"
          className="mt-0.5 shrink-0 text-emerald-700"
          size={20}
        />
        <div className="min-w-0 flex-1">
          <h2 className="font-medium">Status layanan</h2>
          <p
            role="status"
            aria-live="polite"
            className="mt-1 text-sm text-muted-foreground"
          >
            {message}
          </p>
          {requestId && (
            <p className="mt-1 font-mono text-xs text-muted-foreground">
              ID permintaan: {requestId}
            </p>
          )}
        </div>
      </div>
      {status === 'unavailable' && (
        <Button
          type="button"
          className="mt-5"
          variant="outline"
          onClick={() => void retry()}
        >
          <RefreshCw aria-hidden="true" size={16} />
          Coba lagi
        </Button>
      )}
    </section>
  )
}
