import { Info } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import type { ExamRegistrationListQuery } from '../api/exams'
import {
  ExamRegistrationsPanel,
  type ExamSourceFilter,
  type ExamStatusFilter,
} from '../components/ExamRegistrationsPanel'
import { useExamRegistrations } from '../hooks/use-exam-registrations'

export function ExamsPage() {
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const canCreate =
    access.status === 'ready' &&
    access.hasPermission('academic.registration-test', 'create')
  const canUpdate =
    access.status === 'ready' &&
    access.hasPermission('academic.registration-test', 'update')
  const canCorrect =
    access.status === 'ready' &&
    access.hasPermission('academic.registration-test', 'correct')

  const [page, setPage] = useState(1)
  const [statusFilter, setStatusFilter] = useState<ExamStatusFilter>('')
  const [sourceFilter, setSourceFilter] = useState<ExamSourceFilter>('')
  const [search, setSearch] = useState('')

  const query = useMemo<ExamRegistrationListQuery>(
    () => ({
      page,
      limit: 25,
      status: statusFilter || undefined,
      source: sourceFilter || undefined,
      search: search || undefined,
    }),
    [page, statusFilter, sourceFilter, search],
  )

  const list = useExamRegistrations(query, true, () => {
    void refreshSession()
  })

  return (
    <div className="space-y-6">
      <div className="border-b border-border/70 pb-4">
        <p className="text-xs font-semibold tracking-wider text-primary uppercase">
          UJIAN &amp; PROGRES SKS (V5)
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          Ujian SKS &amp; Penilaian Santri
        </h1>
        <p className="mt-1 text-xs text-muted-foreground">
          Kelola pendaftaran ujian SKS, input atau koreksi nilai beserta ambang
          KKM historis, dan pantau capaian SKS per santri.
        </p>
      </div>

      <Alert className="border-sky-500/30 bg-sky-500/5 text-foreground">
        <Info aria-hidden="true" className="text-sky-600" />
        <AlertTitle>Aturan Kelulusan &amp; Percobaan</AlertTitle>
        <AlertDescription>
          Ujian baru memulai percobaan dari <strong>#1</strong> (hasil migrasi
          legacy mempertahankan nomor percobaan aslinya). Hanya nilai yang
          memenuhi KKM saat ujian (<strong>Lulus</strong>) yang dihitung sebagai
          progres SKS tercapai.
        </AlertDescription>
      </Alert>

      <ExamRegistrationsPanel
        status={list.status}
        items={list.items}
        pagination={list.pagination}
        requestId={list.requestId}
        errorCode={list.errorCode}
        errorMessage={list.errorMessage}
        canCreate={canCreate}
        canUpdate={canUpdate}
        canCorrect={canCorrect}
        statusFilter={statusFilter}
        sourceFilter={sourceFilter}
        search={search}
        onApplyFilters={(nextStatus, nextSource, nextSearch) => {
          setStatusFilter(nextStatus)
          setSourceFilter(nextSource)
          setSearch(nextSearch)
          setPage(1)
        }}
        onResetFilters={() => {
          setStatusFilter('')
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
