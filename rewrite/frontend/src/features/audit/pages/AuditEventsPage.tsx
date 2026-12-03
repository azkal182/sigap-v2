import { useAuthSession } from '@/features/auth'
import { AuditEventsListPanel } from '../components/AuditEventsListPanel'
import { useAuditEventsList } from '../hooks/use-audit-events-list'

export function AuditEventsPage() {
  const { refreshSession } = useAuthSession()
  const {
    status,
    events,
    pagination,
    requestId,
    errorCode,
    errorMessage,
    page,
    filters,
    setPage,
    applyFilters,
    resetFilters,
    retry,
  } = useAuditEventsList(25, () => {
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
            Penelusuran Audit Aktivitas
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Memerlukan izin audit:view serta cakupan Putra, Putri, dan seluruh
          asrama
        </p>
      </div>

      <AuditEventsListPanel
        status={status}
        events={events}
        pagination={pagination}
        requestId={requestId}
        errorCode={errorCode}
        errorMessage={errorMessage}
        page={page}
        filters={filters}
        onPageChange={setPage}
        onApplyFilters={applyFilters}
        onResetFilters={resetFilters}
        onRetry={retry}
      />
    </div>
  )
}
