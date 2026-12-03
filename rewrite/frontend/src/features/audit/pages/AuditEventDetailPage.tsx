import { useParams } from 'react-router'
import { useAuthSession } from '@/features/auth'
import { AuditEventDetailPanel } from '../components/AuditEventDetailPanel'
import { useAuditEventDetail } from '../hooks/use-audit-event-detail'

export function AuditEventDetailPage() {
  const { id = '' } = useParams<{ id: string }>()
  const { refreshSession } = useAuthSession()
  const { status, event, requestId, errorCode, errorMessage, retry } =
    useAuditEventDetail(id, () => {
      void refreshSession()
    })

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            AUDIT &amp; KEAMANAN
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Detail Event Audit Aktivitas
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Metadata aman dengan korelasi ID permintaan
        </p>
      </div>

      <AuditEventDetailPanel
        status={status}
        event={event}
        requestId={requestId}
        errorCode={errorCode}
        errorMessage={errorMessage}
        onRetry={retry}
      />
    </div>
  )
}
