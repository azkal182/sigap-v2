import { Info } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import type { HealthVisitListQuery } from '../api/health'
import {
  HealthVisitsPanel,
  type HealthVisitSourceFilter,
  type HealthVisitStateFilter,
} from '../components/HealthVisitsPanel'
import { useHealthVisits } from '../hooks/use-health-visits'

export function HealthVisitsPage() {
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const canRecord =
    access.status === 'ready' && access.hasPermission('health.visit', 'record')
  const canCorrect =
    access.status === 'ready' && access.hasPermission('health.visit', 'correct')

  const [page, setPage] = useState(1)
  const [stateFilter, setStateFilter] = useState<HealthVisitStateFilter>('')
  const [sourceFilter, setSourceFilter] = useState<HealthVisitSourceFilter>('')
  const [search, setSearch] = useState('')

  const query = useMemo<HealthVisitListQuery>(
    () => ({
      page,
      limit: 25,
      state: stateFilter || undefined,
      source: sourceFilter || undefined,
      search: search || undefined,
    }),
    [page, stateFilter, sourceFilter, search],
  )

  const list = useHealthVisits(query, true, () => {
    void refreshSession()
  })

  return (
    <div className="space-y-6">
      <div className="border-b border-border/70 pb-4">
        <p className="text-xs font-semibold tracking-wider text-primary uppercase">
          UKS &amp; KESEHATAN SANTRI (V4)
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          Kunjungan UKS &amp; Rawat Inap
        </h1>
        <p className="mt-1 text-xs text-muted-foreground">
          Catat kunjungan masuk UKS, keluhan, status rawat inap, waktu kembali
          ke kamar secara manual, serta kelola data migrasi kesehatan legacy.
        </p>
      </div>

      <Alert className="border-sky-500/30 bg-sky-500/5 text-foreground">
        <Info aria-hidden="true" className="text-sky-600" />
        <AlertTitle>Integrasi Absensi &amp; Privasi Keluhan</AlertTitle>
        <AlertDescription>
          Santri yang sedang berada di UKS atau kunjungannya bersinggungan
          dengan slot pelajaran otomatis mendapat pilihan awal{' '}
          <strong>Sakit</strong> saat pengajar membuka absensi.{' '}
          <strong>Isi keluhan tidak pernah dikirim ke pengajar</strong>,
          pengajar tetap boleh mengubah pilihan sebelum menyimpan, dan koreksi
          waktu UKS tidak otomatis mengubah absensi tersimpan.
        </AlertDescription>
      </Alert>

      <HealthVisitsPanel
        status={list.status}
        items={list.items}
        pagination={list.pagination}
        requestId={list.requestId}
        errorCode={list.errorCode}
        errorMessage={list.errorMessage}
        canRecord={canRecord}
        canCorrect={canCorrect}
        stateFilter={stateFilter}
        sourceFilter={sourceFilter}
        search={search}
        onApplyFilters={(nextState, nextSource, nextSearch) => {
          setStateFilter(nextState)
          setSourceFilter(nextSource)
          setSearch(nextSearch)
          setPage(1)
        }}
        onResetFilters={() => {
          setStateFilter('')
          setSourceFilter('')
          setSearch('')
          setPage(1)
        }}
        onPageChange={setPage}
        onReload={list.reload}
        onUnauthenticated={() => {
          void refreshSession()
        }}
      />
    </div>
  )
}
