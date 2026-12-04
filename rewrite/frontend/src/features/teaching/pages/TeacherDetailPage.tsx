import {
  AlertCircle,
  ArrowLeft,
  GraduationCap,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import { TeacherDetailWorkspace } from '../components/TeacherDetailWorkspace'
import type { TeachingMutationFeedback } from '../components/TeachingFeedbackAlert'
import { useTeacherDetail } from '../hooks/use-teacher-detail'
import { TEACHER_EDIT_PERMISSIONS } from '../schemas/teaching-schemas'

export function TeacherDetailPage() {
  const { id = '' } = useParams<{ id: string }>()
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const [prevId, setPrevId] = useState(id)
  const [feedback, setFeedback] = useState<TeachingMutationFeedback | null>(
    null,
  )

  if (prevId !== id) {
    setPrevId(id)
    setFeedback(null)
  }

  const handleUnauthenticated = () => {
    void refreshSession()
  }

  const data = useTeacherDetail(id, handleUnauthenticated)

  const canEdit =
    access.status === 'ready' &&
    access.hasAnyPermission(TEACHER_EDIT_PERMISSIONS)
  const isFullScope =
    access.status === 'ready' &&
    access.allDormitories &&
    access.groupScopes.includes('PUTRA') &&
    access.groupScopes.includes('PUTRI')

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            PENGAJARAN &amp; PENJADWALAN
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Detail Pengajar, Asrama &amp; Pengganti
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Penugasan asrama mengajar tidak mengubah cakupan akses akun
        </p>
      </div>

      {data.status === 'loading' ? (
        <Card className="shadow-xs">
          <CardContent className="flex flex-col items-center justify-center gap-2.5 py-14 text-center">
            <Loader2
              aria-hidden="true"
              className="animate-spin text-primary"
              size={24}
            />
            <p role="status" aria-live="polite" className="text-sm font-medium">
              Memuat detail pengajar…
            </p>
          </CardContent>
        </Card>
      ) : data.status === 'forbidden' ? (
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <ShieldAlert aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Akses Detail Pengajar Ditolak</CardTitle>
                  <Badge variant="destructive">
                    {data.errorCode ?? 'FORBIDDEN'}
                  </Badge>
                </div>
                <CardDescription>
                  Anda tidak memiliki izin melihat detail pengajar ini.
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Link
                to="/teaching/teachers"
                className={buttonVariants({ size: 'sm', variant: 'outline' })}
              >
                <ArrowLeft aria-hidden="true" size={14} />
                Kembali
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>Otorisasi Ditolak</AlertTitle>
              <AlertDescription>
                <p>{data.errorMessage ?? 'Akses ditolak.'}</p>
                {data.requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {data.requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      ) : data.status === 'not-found' ? (
        <Card className="shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                <GraduationCap aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Pengajar Tidak Ditemukan</CardTitle>
                  <Badge variant="outline">
                    {data.errorCode ?? 'NOT_FOUND'}
                  </Badge>
                </div>
                <CardDescription>
                  Pengajar tidak ditemukan atau berada di luar cakupan asrama
                  Anda.
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Link
                to="/teaching/teachers"
                className={buttonVariants({ size: 'sm', variant: 'outline' })}
              >
                <ArrowLeft aria-hidden="true" size={14} />
                Daftar Pengajar
              </Link>
            </CardAction>
          </CardHeader>
        </Card>
      ) : data.status === 'error' || !data.teacher ? (
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <CardTitle>Gagal Memuat Detail Pengajar</CardTitle>
            <CardAction>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void data.retry()}
              >
                <RefreshCw aria-hidden="true" size={14} />
                Coba lagi
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>
                {data.errorCode ?? 'SERVICE_UNAVAILABLE'}
              </AlertTitle>
              <AlertDescription>
                <p>{data.errorMessage ?? 'Layanan belum tersedia.'}</p>
                {data.requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {data.requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      ) : (
        <TeacherDetailWorkspace
          key={`${data.teacher.id}-${data.teacher.name}-${String(data.teacher.active)}-${data.teacher.dormitories.map((d) => d.id).join(',')}-${data.substitute?.id ?? 'none'}-${feedback?.requestId ?? 'init'}`}
          teacher={data.teacher}
          substituteStatus={data.substituteStatus}
          substitute={data.substitute}
          substituteErrorMessage={data.substituteErrorMessage}
          requestId={data.requestId}
          manageableDormitories={access.dormitories}
          canEdit={canEdit}
          isFullScope={isFullScope}
          initialFeedback={feedback}
          onChanged={async (nextFeedback) => {
            setFeedback(nextFeedback)
            await data.retry()
          }}
          onUnauthenticated={handleUnauthenticated}
        />
      )}
    </div>
  )
}
