import { useState } from 'react'
import { useLocation, useParams } from 'react-router'
import { PageHeader } from '@/components/shared'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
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

type StudentDetailTab =
  | 'actions'
  | 'history'
  | 'attendance'
  | 'progress'
  | 'leadership'

export function StudentDetailPage() {
  const { id = '' } = useParams<{ id: string }>()
  const location = useLocation()
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const initialRouteFeedback =
    (location.state as LocationFeedbackState | null)?.feedback ?? null

  const canEditStudent =
    access.status === 'ready' && access.hasPermission('student', 'edit')

  const [prevStudentId, setPrevStudentId] = useState(id)
  const [selectedTab, setSelectedTab] = useState<StudentDetailTab | null>(null)
  const [feedback, setFeedback] = useState<StudentMutationFeedback | null>(
    initialRouteFeedback,
  )

  if (prevStudentId !== id) {
    setPrevStudentId(id)
    setSelectedTab(null)
    setFeedback(initialRouteFeedback)
  }

  const activeTab: StudentDetailTab =
    selectedTab ?? (canEditStudent ? 'actions' : 'history')

  const handleUnauthenticated = () => {
    void refreshSession()
  }

  const detail = useStudentDetail(id, handleUnauthenticated)
  const detailReady = detail.status === 'ready' && detail.student !== null

  const history = useStudentHistory(
    id,
    detailReady && activeTab === 'history',
    25,
    handleUnauthenticated,
  )
  const attendanceHistory = useStudentAttendanceHistory(
    id,
    detailReady && activeTab === 'attendance',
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
    await Promise.all([
      detail.retry(),
      activeTab === 'history' ? history.retry() : Promise.resolve(),
    ])
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="DATA AKADEMIK SANTRI"
        title={detail.student?.name ?? 'Profil & Riwayat Akademik Santri'}
        description={
          detail.student
            ? `NIS ${detail.student.nis} · ${detail.student.dormitory?.name ?? 'Tanpa asrama aktif'}`
            : 'Hanya santri dalam cakupan kelompok dan asrama Anda yang dapat diakses.'
        }
        backTo="/students"
        backLabel="Kembali ke Data Santri"
        breadcrumbs={[
          { label: 'Santri', to: '/students' },
          { label: detail.student?.name ?? 'Detail Santri' },
        ]}
      />

      <StudentDetailPanel
        status={detail.status}
        student={detail.student}
        requestId={detail.requestId}
        errorCode={detail.errorCode}
        errorMessage={detail.errorMessage}
        feedback={feedback}
        onRetry={detail.retry}
      />

      {detailReady && detail.student && (
        <Tabs
          value={activeTab}
          onValueChange={(val) => setSelectedTab(val as StudentDetailTab)}
        >
          <TabsList className="w-full justify-start sm:w-fit">
            {canEditStudent && (
              <TabsTrigger value="actions">Aksi &amp; Penempatan</TabsTrigger>
            )}
            <TabsTrigger value="history">Riwayat Akademik</TabsTrigger>
            <TabsTrigger value="attendance">Kehadiran</TabsTrigger>
            <TabsTrigger value="progress">Progres SKS</TabsTrigger>
            <TabsTrigger value="leadership">Kepengurusan</TabsTrigger>
          </TabsList>

          {canEditStudent && (
            <TabsContent value="actions" className="pt-2">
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
            </TabsContent>
          )}

          <TabsContent value="history" className="pt-2">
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
          </TabsContent>

          <TabsContent value="attendance" className="pt-2">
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
          </TabsContent>

          <TabsContent value="progress" className="pt-2">
            {id && <StudentAcademicProgressPanel studentId={id} />}
          </TabsContent>

          <TabsContent value="leadership" className="pt-2">
            {id && <StudentLeadershipHistoryPanel studentId={id} />}
          </TabsContent>
        </Tabs>
      )}
    </div>
  )
}
