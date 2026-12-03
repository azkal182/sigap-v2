import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import {
  useStudentPlacementOptions,
  useStudentsList,
} from '@/features/students'
import { EnrollmentBatchPanel } from '../components/EnrollmentBatchPanel'

export function EnrollmentsPage() {
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const handleUnauthenticated = () => {
    void refreshSession()
  }

  const canEditStudents =
    access.status !== 'ready' || access.hasPermission('student', 'edit')

  const studentsList = useStudentsList(25, handleUnauthenticated, 'ACTIVE')
  const options = useStudentPlacementOptions(
    access.status !== 'loading' && canEditStudents,
    handleUnauthenticated,
  )

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            PENEMPATAN &amp; PERPINDAHAN SANTRI
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Perpindahan Kelas, Kenaikan Fan &amp; Pindah Asrama
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Batch atomik maksimal 100 santri per permintaan dengan audit otomatis
        </p>
      </div>

      <EnrollmentBatchPanel
        studentsStatus={studentsList.status}
        students={studentsList.students}
        pagination={studentsList.pagination}
        studentsRequestId={studentsList.requestId}
        studentsErrorCode={studentsList.errorCode}
        studentsErrorMessage={studentsList.errorMessage}
        page={studentsList.page}
        search={studentsList.search}
        dormitoryFilterId={studentsList.dormitoryId}
        optionsStatus={
          access.status === 'ready' && !canEditStudents
            ? 'forbidden'
            : options.status
        }
        dormitories={options.dormitories}
        classes={options.classes}
        optionsErrorCode={
          access.status === 'ready' && !canEditStudents
            ? 'FORBIDDEN'
            : options.errorCode
        }
        optionsErrorMessage={
          access.status === 'ready' && !canEditStudents
            ? 'Perpindahan dan kenaikan santri memerlukan izin student:edit.'
            : options.errorMessage
        }
        optionsRequestId={options.requestId}
        onPageChange={studentsList.setPage}
        onApplyStudentFilter={(search, dormitoryId) => {
          studentsList.applyFilters({
            search,
            status: 'ACTIVE',
            dormitoryId,
          })
        }}
        onResetStudentFilter={() => {
          studentsList.applyFilters({
            search: '',
            status: 'ACTIVE',
            dormitoryId: '',
          })
        }}
        onRetryStudents={studentsList.retry}
        onRetryOptions={options.retry}
        onBatchSuccess={async () => {
          await Promise.all([studentsList.retry(), options.retry()])
        }}
        onUnauthenticated={handleUnauthenticated}
      />
    </div>
  )
}
