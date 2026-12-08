import { Info } from 'lucide-react'
import { useMemo, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import type { TeacherAttendanceListQuery } from '../api/attendance'
import {
  TeacherAttendancePanel,
  type TeacherAttendanceFiltersState,
} from '../components/TeacherAttendancePanel'
import { useTeacherAttendance } from '../hooks/use-teacher-attendance'

const DEFAULT_FILTERS: TeacherAttendanceFiltersState = {
  status: '',
  source: '',
  from: '',
  to: '',
}

export function TeacherAttendancePage() {
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const canCorrect =
    access.status === 'ready' && access.hasPermission('attendance', 'correct')

  const [page, setPage] = useState(1)
  const [filters, setFilters] =
    useState<TeacherAttendanceFiltersState>(DEFAULT_FILTERS)

  const query = useMemo<TeacherAttendanceListQuery>(
    () => ({
      page,
      limit: 25,
      status: filters.status || undefined,
      source: filters.source || undefined,
      from: filters.from || undefined,
      to: filters.to || undefined,
    }),
    [page, filters],
  )

  const list = useTeacherAttendance(query, true, () => {
    void refreshSession()
  })

  return (
    <div className="space-y-6">
      <div className="border-b border-border/70 pb-4">
        <p className="text-xs font-semibold tracking-wider text-primary uppercase">
          KEHADIRAN PENGAJAR &amp; PENGGANTI (V2)
        </p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          Kehadiran Pengajar
        </h1>
        <p className="mt-1 text-xs text-muted-foreground">
          Pantau kehadiran pengajar utama, pengajar pengganti 1:1, pengisian
          akses darurat, serta arsip kehadiran pengajar legacy.
        </p>
      </div>

      <Alert className="border-sky-500/30 bg-sky-500/5 text-foreground">
        <Info aria-hidden="true" className="text-sky-600" />
        <AlertTitle>Aturan Kehadiran Pengajar &amp; Arsip Legacy</AlertTitle>
        <AlertDescription>
          Saat pengajar pengganti mengisi absensi kelas, pengganti tercatat{' '}
          <strong>Hadir</strong> dan pengajar utama tercatat{' '}
          <strong>Tidak Hadir</strong>. Bila keduanya berhalangan, petugas
          berwenang (<code>attendance:correct</code>) dapat mengisi melalui
          akses darurat. Pada arsip legacy, default <code>ABSENT</code> bukan
          bukti konfirmasi ketidakhadiran.
        </AlertDescription>
      </Alert>

      <TeacherAttendancePanel
        status={list.status}
        items={list.items}
        pagination={list.pagination}
        requestId={list.requestId}
        errorCode={list.errorCode}
        errorMessage={list.errorMessage}
        canCorrect={canCorrect}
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
        onReload={list.reload}
        onUnauthenticated={() => {
          void refreshSession()
        }}
      />
    </div>
  )
}
