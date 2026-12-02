import { useParams } from 'react-router'
import { useAuthSession } from '@/features/auth'
import { StudentDetailPanel } from '../components/StudentDetailPanel'
import { useStudentDetail } from '../hooks/use-student-detail'

export function StudentDetailPage() {
  const { id = '' } = useParams<{ id: string }>()
  const { refreshSession } = useAuthSession()
  const { status, student, requestId, errorCode, errorMessage, retry } =
    useStudentDetail(id, () => {
      void refreshSession()
    })

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            DATA AKADEMIK SANTRI
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Profil & Penempatan Akademik Santri
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Hanya santri dalam cakupan kelompok dan asrama Anda yang dapat diakses
        </p>
      </div>

      <StudentDetailPanel
        status={status}
        student={student}
        requestId={requestId}
        errorCode={errorCode}
        errorMessage={errorMessage}
        onRetry={retry}
      />
    </div>
  )
}
