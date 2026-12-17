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
      <div className="border-b border-border/70 pb-4">
        <p className="text-xs font-semibold tracking-wider text-primary uppercase">
          AUDIT &amp; KEAMANAN
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          Penelusuran Audit Aktivitas
        </h1>
        <p className="mt-1 text-xs text-muted-foreground">
          Log aktivitas autentikasi, akses santri, administrasi akses, dan
          pembacaan audit (WIB). Hanya metadata aman yang ditampilkan.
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
