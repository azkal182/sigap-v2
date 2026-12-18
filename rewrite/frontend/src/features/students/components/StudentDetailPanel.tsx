import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  BookOpenCheck,
  Building2,
  Fingerprint,
  GraduationCap,
  IdCard,
  Loader2,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  UserX,
} from 'lucide-react'
import { Link } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import type { Student } from '../api/students'
import type { StudentDetailStatus } from '../hooks/use-student-detail'
import { StudentGroupBadge, StudentStatusBadge } from './StudentBadges'
import {
  StudentFeedbackAlert,
  type StudentMutationFeedback,
} from './StudentFeedbackAlert'

export interface StudentDetailPanelProps {
  status: StudentDetailStatus
  student: Student | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  feedback?: StudentMutationFeedback | null
  onRetry: () => Promise<void>
}

export function StudentDetailPanel({
  status,
  student,
  requestId,
  errorCode,
  errorMessage,
  feedback = null,
  onRetry,
}: StudentDetailPanelProps) {
  if (status === 'loading') {
    return (
      <section aria-label="Detail santri akademik">
        <Card className="shadow-xs">
          <CardContent className="flex flex-col items-center justify-center gap-2.5 py-14 text-center">
            <Loader2
              aria-hidden="true"
              className="animate-spin text-primary"
              size={24}
            />
            <p role="status" aria-live="polite" className="text-sm font-medium">
              Memuat detail santri…
            </p>
            <p className="text-xs text-muted-foreground">
              Memverifikasi cakupan akses dan memuat profil akademik santri.
            </p>
          </CardContent>
        </Card>
      </section>
    )
  }

  if (status === 'forbidden') {
    return (
      <section aria-label="Detail santri akademik" className="space-y-4">
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <ShieldAlert aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Akses Detail Santri Ditolak</CardTitle>
                  <Badge variant="destructive">
                    {errorCode ?? 'FORBIDDEN'}
                  </Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Anda tidak memiliki izin untuk melihat profil akademik santri.
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Link
                to="/students"
                className={buttonVariants({ size: 'sm', variant: 'outline' })}
              >
                <ArrowLeft aria-hidden="true" size={14} />
                Kembali ke Daftar
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>Akses Ditolak oleh Server</AlertTitle>
              <AlertDescription>
                <p>{errorMessage ?? 'Akses ditolak.'}</p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      </section>
    )
  }

  if (status === 'not-found') {
    return (
      <section aria-label="Detail santri akademik" className="space-y-4">
        <Card className="shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                <UserX aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Santri Tidak Ditemukan</CardTitle>
                  <Badge variant="outline">{errorCode ?? 'NOT_FOUND'}</Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Data santri tidak ditemukan atau berada di luar cakupan
                  kelompok (Putra/Putri) dan asrama Anda.
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Link
                to="/students"
                className={buttonVariants({ size: 'sm', variant: 'outline' })}
              >
                <ArrowLeft aria-hidden="true" size={14} />
                Kembali ke Daftar
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Alert className="bg-muted/30">
              <AlertCircle aria-hidden="true" />
              <AlertTitle>Data Tidak Tersedia dalam Cakupan Anda</AlertTitle>
              <AlertDescription>
                <p>
                  {errorMessage ??
                    'Data santri tidak tersedia atau disembunyikan oleh kebijakan cakupan akses.'}
                </p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs text-muted-foreground">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      </section>
    )
  }

  if (status === 'error' || !student) {
    return (
      <section aria-label="Detail santri akademik" className="space-y-4">
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <AlertCircle aria-hidden="true" size={20} />
              </div>
              <div>
                <CardTitle>Gagal Memuat Detail Santri</CardTitle>
                <CardDescription>
                  Terjadi gangguan saat mengambil profil akademik santri.
                </CardDescription>
              </div>
            </div>
            <CardAction className="flex items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void onRetry()}
              >
                <RefreshCw aria-hidden="true" size={14} />
                Coba lagi
              </Button>
              <Link
                to="/students"
                className={buttonVariants({ size: 'sm', variant: 'ghost' })}
              >
                <ArrowLeft aria-hidden="true" size={14} />
                Daftar Santri
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>{errorCode ?? 'SERVICE_UNAVAILABLE'}</AlertTitle>
              <AlertDescription>
                <p>{errorMessage ?? 'Layanan belum tersedia.'}</p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      </section>
    )
  }

  const initials =
    student.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'ST'

  return (
    <section aria-label="Detail santri akademik" className="space-y-5">
      <div>
        <Link
          to="/students"
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          <ArrowLeft aria-hidden="true" size={14} />
          Kembali ke Daftar Santri
        </Link>
      </div>

      <StudentFeedbackAlert feedback={feedback} />

      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-5">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3.5">
              <div
                aria-hidden="true"
                className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary text-base font-semibold text-primary-foreground shadow-xs"
              >
                {initials}
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-xl font-semibold">
                    {student.name}
                  </CardTitle>
                  <StudentStatusBadge status={student.status} />
                  <StudentGroupBadge group={student.groupScope} />
                </div>
                <CardDescription className="mt-1 font-mono text-xs">
                  NIS: {student.nis}
                </CardDescription>
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-6 pt-3">
          {!student.externalMemberId && (
            <Alert className="border-amber-500/50 bg-amber-500/10">
              <AlertTriangle aria-hidden="true" />
              <AlertTitle>ID Anggota Integrasi Belum Diisi</AlertTitle>
              <AlertDescription>
                Santri ini belum memiliki ID Anggota integrasi, sehingga
                sinkronisasi otomatis identitas anggota belum dapat berjalan.
                Anda dapat mengisinya secara manual pada panel Tindakan di
                bawah.
              </AlertDescription>
            </Alert>
          )}
          <dl className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3">
            <div className="rounded-xl border border-border/80 bg-muted/35 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <UserCheck aria-hidden="true" size={14} />
                <span>Nama Lengkap Santri</span>
              </dt>
              <dd className="mt-1.5 text-sm font-semibold text-foreground">
                {student.name}
              </dd>
            </div>

            <div className="rounded-xl border border-border/80 bg-muted/35 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Fingerprint aria-hidden="true" size={14} />
                <span>Nomor Induk Santri (NIS)</span>
              </dt>
              <dd className="mt-1.5 font-mono text-sm font-semibold text-foreground">
                {student.nis}
              </dd>
            </div>

            <div className="rounded-xl border border-border/80 bg-muted/35 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <IdCard aria-hidden="true" size={14} />
                <span>ID Anggota Integrasi</span>
              </dt>
              <dd className="mt-1.5 font-mono text-sm font-medium text-foreground">
                {student.externalMemberId ? (
                  student.externalMemberId
                ) : (
                  <Badge
                    variant="outline"
                    className="border-amber-500/50 bg-amber-500/10 font-sans text-xs text-amber-800 dark:text-amber-300"
                  >
                    Belum ditautkan
                  </Badge>
                )}
              </dd>
            </div>

            <div className="rounded-xl border border-border/80 bg-muted/35 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <Building2 aria-hidden="true" size={14} />
                <span>Penempatan Asrama</span>
              </dt>
              <dd className="mt-1.5 text-sm font-semibold text-foreground">
                {student.dormitory
                  ? student.dormitory.name
                  : 'Belum ditempatkan'}
              </dd>
            </div>

            <div className="rounded-xl border border-border/80 bg-muted/35 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <GraduationCap aria-hidden="true" size={14} />
                <span>Kelas Akademik</span>
              </dt>
              <dd className="mt-1.5 text-sm font-semibold text-foreground">
                {student.class ? student.class.name : 'Belum ada kelas aktif'}
              </dd>
            </div>

            <div className="rounded-xl border border-border/80 bg-muted/35 p-4">
              <dt className="flex items-center gap-1.5 text-xs font-medium text-muted-foreground">
                <BookOpenCheck aria-hidden="true" size={14} />
                <span>Fan / Kurikulum</span>
              </dt>
              <dd className="mt-1.5 text-sm font-semibold text-foreground">
                {student.class
                  ? student.class.track.name
                  : 'Belum mengikuti fan'}
              </dd>
            </div>
          </dl>
        </CardContent>

        <CardFooter className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <span className="font-mono">ID Santri: {student.id}</span>
          {requestId && (
            <span className="font-mono">ID permintaan: {requestId}</span>
          )}
        </CardFooter>
      </Card>
    </section>
  )
}
