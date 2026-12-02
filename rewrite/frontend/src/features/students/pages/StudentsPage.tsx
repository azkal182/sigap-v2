import { useAuthSession } from '@/features/auth'
import { StudentListPanel } from '../components/StudentListPanel'
import { useStudentsList } from '../hooks/use-students-list'

export function StudentsPage() {
  const { refreshSession } = useAuthSession()
  const {
    status,
    students,
    pagination,
    requestId,
    errorCode,
    errorMessage,
    page,
    search,
    statusFilter,
    setPage,
    applyFilters,
    resetFilters,
    retry,
  } = useStudentsList(25, () => {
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
            Direktori & Cakupan Santri
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Pemisahan akses Putra/Putri dan asrama ditegakkan di server
        </p>
      </div>

      <StudentListPanel
        status={status}
        students={students}
        pagination={pagination}
        requestId={requestId}
        errorCode={errorCode}
        errorMessage={errorMessage}
        page={page}
        search={search}
        statusFilter={statusFilter}
        onPageChange={setPage}
        onApplyFilters={applyFilters}
        onResetFilters={resetFilters}
        onRetry={retry}
      />
    </div>
  )
}
