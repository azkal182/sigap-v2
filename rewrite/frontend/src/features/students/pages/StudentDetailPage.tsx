import { useState } from 'react'
import { useLocation, useParams } from 'react-router'
import { useMyAccess } from '@/features/access'
import {
  StudentAttendanceHistoryPanel,
  useStudentAttendanceHistory,
} from '@/features/attendance'
import { useAuthSession } from '@/features/auth'
import { StudentAcademicProgressPanel } from '@/features/exams'
import { StudentLeadershipHistoryPanel } from '@/features/leadership'
import { StudentActionsPanel } from '../components/StudentActionsPanel'
import { StudentDetailPanel } from '../components/StudentDetailPanel'
import type { StudentMutationFeedback } from '../components/StudentFeedbackAlert'
import { StudentHistoryPanel } from '../components/StudentHistoryPanel'
import { useStudentDetail } from '../hooks/use-student-detail'
import { useStudentHistory } from '../hooks/use-student-history'
import { useStudentPlacementOptions } from '../hooks/use-student-placement-options'

interface LocationFeedbackState {
  feedback?: StudentMutationFeedback
}

export function StudentDetailPage() {
  const { id = '' } = useParams<{ id: string }>()
  const location = useLocation()
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const initialRouteFeedback =
    (location.state as LocationFeedbackState | null)?.feedback ?? null

  const [prevStudentId, setPrevStudentId] = useState(id)
  const [feedback, setFeedback] = useState<StudentMutationFeedback | null>(
    initialRouteFeedback,
  )

  if (prevStudentId !== id) {
    setPrevStudentId(id)
    setFeedback(initialRouteFeedback)
  }

  const handleUnauthenticated = () => {
    void refreshSession()
  }

  const detail = useStudentDetail(id, handleUnauthenticated)

  const canEditStudent =
    access.status === 'ready' && access.hasPermission('student', 'edit')
  const detailReady = detail.status === 'ready' && detail.student !== null

  const history = useStudentHistory(id, detailReady, 25, handleUnauthenticated)
  const attendanceHistory = useStudentAttendanceHistory(
    id,
    detailReady,
    25,
    handleUnauthenticated,
  )

  const placementOptions = useStudentPlacementOptions(
    detailReady && canEditStudent,
    handleUnauthenticated,
  )

  const handleMutationSuccess = async (
    nextFeedback: StudentMutationFeedback,
  ) => {
    setFeedback(nextFeedback)
    await Promise.all([detail.retry(), history.retry()])
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            DATA AKADEMIK SANTRI
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Profil &amp; Riwayat Akademik Santri
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Hanya santri dalam cakupan kelompok dan asrama Anda yang dapat diakses
        </p>
      </div>

      <StudentDetailPanel
        status={detail.status}
        student={detail.student}
        requestId={detail.requestId}
        errorCode={detail.errorCode}
        errorMessage={detail.errorMessage}
        feedback={feedback}
        onRetry={detail.retry}
      />

      {detailReady && detail.student && canEditStudent && (
        <StudentActionsPanel
          key={`${detail.student.id}-${detail.student.status}-${detail.student.dormitory?.id ?? 'none'}-${detail.student.class?.id ?? 'none'}`}
          student={detail.student}
          optionsStatus={placementOptions.status}
          dormitories={placementOptions.dormitories}
          classes={placementOptions.classes}
          optionsErrorCode={placementOptions.errorCode}
          optionsErrorMessage={placementOptions.errorMessage}
          optionsRequestId={placementOptions.requestId}
          onRetryOptions={placementOptions.retry}
          onMutationSuccess={handleMutationSuccess}
          onUnauthenticated={handleUnauthenticated}
        />
      )}

      {detailReady && (
        <StudentHistoryPanel
          status={history.status}
          events={history.events}
          pagination={history.pagination}
          page={history.page}
          requestId={history.requestId}
          errorCode={history.errorCode}
          errorMessage={history.errorMessage}
          onPageChange={history.setPage}
          onRetry={history.retry}
        />
      )}

      {detailReady && (
        <StudentAttendanceHistoryPanel
          status={attendanceHistory.status}
          items={attendanceHistory.items}
          pagination={attendanceHistory.pagination}
          page={attendanceHistory.page}
          requestId={attendanceHistory.requestId}
          errorCode={attendanceHistory.errorCode}
          errorMessage={attendanceHistory.errorMessage}
          onPageChange={attendanceHistory.setPage}
          onRetry={attendanceHistory.retry}
        />
      )}

      {detailReady && id && <StudentAcademicProgressPanel studentId={id} />}
      {detailReady && id && <StudentLeadershipHistoryPanel studentId={id} />}
    </div>
  )
}
