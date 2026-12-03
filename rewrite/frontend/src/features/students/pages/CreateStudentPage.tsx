import {
  AlertCircle,
  ArrowLeft,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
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
import { CreateStudentPanel } from '../components/CreateStudentPanel'
import type { StudentMutationFeedback } from '../components/StudentFeedbackAlert'
import { useStudentPlacementOptions } from '../hooks/use-student-placement-options'

export function CreateStudentPage() {
  const navigate = useNavigate()
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const canViewStudents =
    access.status !== 'ready' || access.hasPermission('student', 'view')
  const deniedByMyAccess =
    access.status === 'ready' && !access.hasPermission('student', 'add')
  const shouldLoadOptions =
    access.status !== 'loading' && !deniedByMyAccess

  const options = useStudentPlacementOptions(shouldLoadOptions, () => {
    void refreshSession()
  })

  const [stayFeedback, setStayFeedback] =
    useState<StudentMutationFeedback | null>(null)

  const handleCreated = (studentId: string, requestId: string | null) => {
    const feedback: StudentMutationFeedback = {
      kind: 'success',
      title: 'Santri Baru Berhasil Ditambahkan',
      message: canViewStudents
        ? 'Santri telah tersimpan dengan status Aktif. Anda dapat melanjutkan penempatan kelas dari halaman profil ini.'
        : `Santri baru berhasil tersimpan dengan ID ${studentId}. Akun Anda tidak memiliki izin student:view untuk membuka halaman detail.`,
      requestId,
    }
    if (canViewStudents) {
      void navigate(`/students/${encodeURIComponent(studentId)}`, {
        state: { feedback },
      })
      return
    }
    setStayFeedback(feedback)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            DATA AKADEMIK SANTRI
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Tambah Santri Akademik
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Identitas diambil dari sumber anggota dan ditempatkan pada asrama
          dalam cakupan Anda
        </p>
      </div>

      {access.status === 'loading' || options.status === 'loading' ? (
        <Card className="shadow-xs">
          <CardContent className="flex flex-col items-center justify-center gap-2.5 py-14 text-center">
            <Loader2
              aria-hidden="true"
              className="animate-spin text-primary"
              size={24}
            />
            <p role="status" aria-live="polite" className="text-sm font-medium">
              Memuat opsi penempatan asrama…
            </p>
            <p className="text-xs text-muted-foreground">
              Mengambil daftar asrama sesuai cakupan kelompok dan hak akses Anda.
            </p>
          </CardContent>
        </Card>
      ) : deniedByMyAccess || options.status === 'forbidden' ? (
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <ShieldAlert aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Akses Tambah Santri Ditolak</CardTitle>
                  <Badge variant="destructive">
                    {options.errorCode ?? 'FORBIDDEN'}
                  </Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Penambahan santri baru memerlukan izin{' '}
                  <code className="rounded bg-muted px-1 py-0.5 font-mono text-[11px]">
                    student:add
                  </code>
                  .
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Link
                to={canViewStudents ? '/students' : '/'}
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
              <AlertTitle>Otorisasi Tidak Mencukupi</AlertTitle>
              <AlertDescription>
                <p>
                  {options.errorMessage ??
                    'Akun Anda tidak memiliki kewenangan untuk menambahkan santri baru.'}
                </p>
                {options.requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {options.requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      ) : options.status === 'error' ? (
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <AlertCircle aria-hidden="true" size={20} />
              </div>
              <div>
                <CardTitle>Gagal Memuat Katalog Penempatan</CardTitle>
                <CardDescription>
                  Formulir penambahan santri ditahan hingga daftar asrama
                  berhasil dimuat dari server.
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void options.retry()}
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
                {options.errorCode ?? 'SERVICE_UNAVAILABLE'}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {options.errorMessage ??
                    'Tidak dapat memuat opsi penempatan saat ini.'}
                </p>
                {options.requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {options.requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      ) : (
        <CreateStudentPanel
          key={stayFeedback?.requestId ?? 'create-student-form'}
          dormitories={options.dormitories}
          canViewStudents={canViewStudents}
          initialFeedback={stayFeedback}
          onCreated={handleCreated}
          onUnauthenticated={() => {
            void refreshSession()
          }}
        />
      )}
    </div>
  )
}
