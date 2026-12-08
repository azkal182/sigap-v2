import { Info, ShieldAlert } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import type { ShadowEventsListQuery } from '../api/shadow'
import { ShadowEventsListPanel } from '../components/ShadowEventsListPanel'
import { ShadowSummarySection } from '../components/ShadowSummarySection'
import { useShadowEventsList } from '../hooks/use-shadow-events-list'
import { useShadowSummary } from '../hooks/use-shadow-summary'
import type { ShadowEventsFilterFormValues } from '../schemas/shadow-filters'

const DEFAULT_FILTERS: ShadowEventsFilterFormValues = {
  domain: '',
  status: '',
  comparisonStatus: '',
  eventType: '',
  from: '',
  to: '',
  limit: 25,
}

export function ShadowMonitoringPage() {
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const canMonitorShadow =
    access.status === 'error' ||
    (access.status === 'ready' &&
      access.hasPermission('shadow', 'monitor') &&
      access.groupScopes.includes('PUTRA') &&
      access.groupScopes.includes('PUTRI'))

  const [page, setPage] = useState(1)
  const [filters, setFilters] =
    useState<ShadowEventsFilterFormValues>(DEFAULT_FILTERS)

  const query = useMemo<ShadowEventsListQuery>(
    () => ({
      page,
      limit: filters.limit,
      domain: filters.domain || undefined,
      status: filters.status || undefined,
      comparisonStatus: filters.comparisonStatus || undefined,
      eventType: filters.eventType || undefined,
      from: filters.from || undefined,
      to: filters.to || undefined,
    }),
    [page, filters],
  )

  const summary = useShadowSummary(canMonitorShadow, () => {
    void refreshSession()
  })
  const events = useShadowEventsList(query, canMonitorShadow, () => {
    void refreshSession()
  })

  const availableDomains = useMemo(
    () =>
      summary.data?.domains.map((d) => d.domain) ?? [
        'attendance',
        'student',
        'academic_structure',
        'teaching',
        'security',
        'uks',
        'exam',
        'survey',
        'dauroh',
        'leadership',
      ],
    [summary.data],
  )

  return (
    <div className="space-y-6">
      <div className="border-b border-border/70 pb-4">
        <p className="text-xs font-semibold tracking-wider text-primary uppercase">
          OBSERVABILITY &amp; SHADOW (V1s)
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          Monitoring Shadow Testing
        </h1>
        <p className="mt-1 text-xs text-muted-foreground">
          Pantau cakupan domain, antrean event, lag, retry, dan hasil
          perbandingan bisnis pada lingkungan shadow terisolasi tanpa PII atau
          keluhan UKS.
        </p>
      </div>

      {access.status === 'ready' && !canMonitorShadow ? (
        <Alert
          variant="destructive"
          className="border-destructive/30 bg-destructive/5"
        >
          <ShieldAlert aria-hidden="true" />
          <AlertTitle>Akses Monitoring Shadow Ditolak</AlertTitle>
          <AlertDescription>
            Halaman ini memerlukan permission <code>shadow:monitor</code> serta
            cakupan penuh (<code>PUTRA</code>, <code>PUTRI</code>, dan seluruh
            asrama terdaftar).
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <Alert className="border-sky-500/30 bg-sky-500/5 text-foreground">
            <Info aria-hidden="true" className="text-sky-600" />
            <AlertTitle>Batas Monitoring Shadow</AlertTitle>
            <AlertDescription>
              Dashboard ini memantau eksekusi shadow terisolasi dan{' '}
              <strong>bukan bukti kesiapan cutover</strong> atau kelengkapan
              sinkronisasi live. Akses dan aksi retry dicatat di log audit.
            </AlertDescription>
          </Alert>

          <ShadowSummarySection
            status={summary.status}
            data={summary.data}
            requestId={summary.requestId}
            errorCode={summary.errorCode}
            errorMessage={summary.errorMessage}
            onReload={summary.reload}
          />

          <ShadowEventsListPanel
            status={events.status}
            items={events.items}
            pagination={events.pagination}
            requestId={events.requestId}
            errorCode={events.errorCode}
            errorMessage={events.errorMessage}
            domains={availableDomains}
            filters={filters}
            onApplyFilters={(next) => {
              setFilters(next)
              setPage(1)
            }}
            onResetFilters={() => {
              setFilters(DEFAULT_FILTERS)
              setPage(1)
            }}
            onPageChange={setPage}
            onReload={events.reload}
          />
        </>
      )}
    </div>
  )
}
