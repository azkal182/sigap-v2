import { Info } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import type { SecurityGateListQuery } from '../api/security'
import {
  GatePassListPanel,
  type GatePassSourceFilter,
  type GatePassStateFilter,
} from '../components/GatePassListPanel'
import { useGatePasses } from '../hooks/use-gate-passes'

export function SecurityGatePage() {
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const canRecord =
    access.status === 'ready' && access.hasPermission('security.gate', 'record')
  const canCorrect =
    access.status === 'ready' &&
    access.hasPermission('security.gate', 'correct')

  const [page, setPage] = useState(1)
  const [stateFilter, setStateFilter] = useState<GatePassStateFilter>('')
  const [sourceFilter, setSourceFilter] = useState<GatePassSourceFilter>('')
  const [search, setSearch] = useState('')

  const query = useMemo<SecurityGateListQuery>(
    () => ({
      page,
      limit: 25,
      state: stateFilter || undefined,
      source: sourceFilter || undefined,
      search: search || undefined,
    }),
    [page, stateFilter, sourceFilter, search],
  )

  const list = useGatePasses(query, true, () => {
    void refreshSession()
  })

  return (
    <div className="space-y-6">
      <div className="border-b border-border/70 pb-4">
        <p className="text-xs font-semibold tracking-wider text-primary uppercase">
          KEAMANAN KELUAR–KEMBALI
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          Keamanan Keluar–Kembali Santri
        </h1>
        <p className="mt-1 text-xs text-muted-foreground">
          Catat izin keluar sementara maupun pulang ke rumah hingga kembali ke
          pondok, perpanjang rencana kembali, pantau santri terlambat, serta
          kelola catatan hasil migrasi izin keamanan legacy dalam satu daftar.
        </p>
      </div>

      <Alert className="border-sky-500/30 bg-sky-500/5 text-foreground">
        <Info aria-hidden="true" className="text-sky-600" />
        <AlertTitle>Integrasi dengan Absensi Harian</AlertTitle>
        <AlertDescription>
          Santri yang sedang di luar atau periode keluarnya bersinggungan dengan
          slot pelajaran otomatis mendapat pilihan awal <strong>Izin</strong>{' '}
          saat pengajar membuka absensi. Pengajar tetap dapat mengubah pilihan
          sebelum menyimpan, dan koreksi waktu keamanan tidak otomatis mengubah
          absensi yang sudah tersimpan.
        </AlertDescription>
      </Alert>

      <GatePassListPanel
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
