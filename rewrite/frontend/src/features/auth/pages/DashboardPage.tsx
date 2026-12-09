import {
  AlertTriangle,
  ArrowRight,
  Award,
  BarChart3,
  ClipboardCheck,
  Eye,
  HeartPulse,
  ShieldCheck,
  Users,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { PageHeader } from '@/components/shared'
import { Badge } from '@/components/ui/badge'
import { buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Skeleton } from '@/components/ui/skeleton'
import { useMyAccess } from '@/features/access'
import { ServiceStatusCard } from '@/features/system'
import {
  fetchDashboardSummary,
  type DashboardSummaryData,
} from '../api/dashboard'
import { SessionWorkspace } from '../components/SessionWorkspace'
import { useAuthSession } from '../hooks/use-auth-session'

export function DashboardPage() {
  const {
    user,
    requestId,
    logoutError,
    isSubmittingLogout,
    isSubmittingPassword,
    logout,
    changePassword,
  } = useAuthSession()
  const access = useMyAccess()

  const canLoadSummary =
    access.status === 'ready' &&
    (access.hasPermission('attendance', 'monitor') ||
      access.hasPermission('attendance', 'view') ||
      access.hasPermission('teacher.schedule', 'view') ||
      access.hasPermission('security.gate', 'view') ||
      access.hasPermission('health.visit', 'view') ||
      access.hasPermission('academic.registration-test', 'view') ||
      access.hasPermission('student', 'view'))

  const isSystemAdmin =
    access.status === 'ready' &&
    (access.hasPermission('user', 'view') ||
      access.hasPermission('shadow', 'monitor') ||
      access.hasPermission('audit', 'view') ||
      access.hasPermission('integration', 'manage'))

  const [summary, setSummary] = useState<DashboardSummaryData | null>(null)
  const [loadingSummary, setLoadingSummary] = useState(false)

  useEffect(() => {
    if (!canLoadSummary) return
    const controller = new AbortController()
    let active = true
    const timer = window.setTimeout(() => {
      if (active) setLoadingSummary(true)
    }, 0)

    fetchDashboardSummary(controller.signal)
      .then((data) => {
        if (active) setSummary(data)
      })
      .catch(() => {
        if (active) setSummary(null)
      })
      .finally(() => {
        if (active) setLoadingSummary(false)
      })

    return () => {
      active = false
      window.clearTimeout(timer)
      controller.abort()
    }
  }, [canLoadSummary])

  if (!user) {
    return null
  }

  const quickActions: {
    label: string
    to: string
    icon: typeof ClipboardCheck
    variant?: 'default' | 'outline'
  }[] = []

  if (access.status === 'ready') {
    if (access.hasPermission('attendance', 'view')) {
      quickActions.push({
        label: 'Isi Absensi Hari Ini',
        to: '/attendance',
        icon: ClipboardCheck,
        variant: 'default',
      })
    }
    if (access.hasPermission('attendance', 'monitor')) {
      quickActions.push({
        label: 'Monitoring Absensi',
        to: '/attendance/monitor',
        icon: Eye,
        variant: 'outline',
      })
    }
    if (access.hasPermission('security.gate', 'view')) {
      quickActions.push({
        label: 'Keamanan Keluar–Kembali',
        to: '/security/gate-passes',
        icon: ShieldCheck,
        variant: quickActions.length === 0 ? 'default' : 'outline',
      })
    }
    if (access.hasPermission('health.visit', 'view')) {
      quickActions.push({
        label: 'Kunjungan UKS',
        to: '/health/visits',
        icon: HeartPulse,
        variant: quickActions.length === 0 ? 'default' : 'outline',
      })
    }
    if (access.hasPermission('academic.registration-test', 'view')) {
      quickActions.push({
        label: 'Ujian & Progres SKS',
        to: '/exams',
        icon: Award,
        variant: 'outline',
      })
    }
    if (access.hasPermission('student', 'view')) {
      quickActions.push({
        label: 'Data Santri',
        to: '/students',
        icon: Users,
        variant: 'outline',
      })
    }
    if (
      access.hasPermission('report-attend', 'view') ||
      access.hasPermission('dormitory.report', 'view')
    ) {
      quickActions.push({
        label: 'Laporan Akademik',
        to: '/reports',
        icon: BarChart3,
        variant: 'outline',
      })
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="BERANDA OPERASIONAL"
        title={`Selamat bertugas, ${user.name}`}
        description={
          summary?.date
            ? `Ringkasan aktivitas harian Anda untuk tanggal ${summary.date} (WIB).`
            : 'Pilih pintasan tugas harian atau kelola akun Anda di bawah ini.'
        }
      />

      {canLoadSummary && (
        <section aria-label="Ringkasan tugas harian" className="space-y-3">
          {loadingSummary && !summary ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <Skeleton className="h-28 rounded-xl" />
              <Skeleton className="h-28 rounded-xl" />
              <Skeleton className="h-28 rounded-xl" />
            </div>
          ) : summary ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {summary.attendance && (
                <Card className="shadow-2xs">
                  <CardHeader className="pb-2">
                    <CardDescription className="flex items-center justify-between text-xs font-medium">
                      <span>Absensi Hari Ini</span>
                      <ClipboardCheck
                        aria-hidden="true"
                        className="size-4 text-primary"
                      />
                    </CardDescription>
                    <CardTitle className="text-2xl font-bold">
                      {summary.attendance.todayOpenSchedules}
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                        belum diisi
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 pt-0">
                    <p className="text-xs text-muted-foreground">
                      {summary.attendance.todaySavedSchedules} dari{' '}
                      {summary.attendance.todayTotalSchedules} jadwal tersimpan
                    </p>
                    <Link
                      to={
                        summary.attendance.scopeMode === 'MONITOR'
                          ? '/attendance/monitor'
                          : '/attendance'
                      }
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      <span>
                        {summary.attendance.scopeMode === 'MONITOR'
                          ? 'Buka Monitoring'
                          : 'Buka Jadwal Saya'}
                      </span>
                      <ArrowRight aria-hidden="true" className="size-3" />
                    </Link>
                  </CardContent>
                </Card>
              )}

              {summary.security && (
                <Card className="shadow-2xs">
                  <CardHeader className="pb-2">
                    <CardDescription className="flex items-center justify-between text-xs font-medium">
                      <span>Santri di Luar Pondok</span>
                      <ShieldCheck
                        aria-hidden="true"
                        className="size-4 text-primary"
                      />
                    </CardDescription>
                    <CardTitle className="text-2xl font-bold">
                      {summary.security.activeOutCount}
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                        santri
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 pt-0">
                    {summary.security.overdueCount > 0 ? (
                      <Badge variant="destructive" className="gap-1 text-[11px]">
                        <AlertTriangle aria-hidden="true" className="size-3" />
                        {summary.security.overdueCount} terlambat kembali
                      </Badge>
                    ) : (
                      <p className="text-xs text-muted-foreground">
                        Tidak ada yang terlambat kembali
                      </p>
                    )}
                    <div>
                      <Link
                        to="/security/gate-passes"
                        className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                      >
                        <span>Buka Perizinan</span>
                        <ArrowRight aria-hidden="true" className="size-3" />
                      </Link>
                    </div>
                  </CardContent>
                </Card>
              )}

              {summary.health && (
                <Card className="shadow-2xs">
                  <CardHeader className="pb-2">
                    <CardDescription className="flex items-center justify-between text-xs font-medium">
                      <span>Santri di UKS</span>
                      <HeartPulse
                        aria-hidden="true"
                        className="size-4 text-rose-600"
                      />
                    </CardDescription>
                    <CardTitle className="text-2xl font-bold">
                      {summary.health.activeVisitCount}
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                        aktif
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 pt-0">
                    <p className="text-xs text-muted-foreground">
                      {summary.health.inpatientCount} santri rawat inap aktif
                    </p>
                    <Link
                      to="/health/visits"
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      <span>Buka Kunjungan UKS</span>
                      <ArrowRight aria-hidden="true" className="size-3" />
                    </Link>
                  </CardContent>
                </Card>
              )}

              {summary.exams && (
                <Card className="shadow-2xs">
                  <CardHeader className="pb-2">
                    <CardDescription className="flex items-center justify-between text-xs font-medium">
                      <span>Ujian Menunggu Nilai</span>
                      <Award
                        aria-hidden="true"
                        className="size-4 text-primary"
                      />
                    </CardDescription>
                    <CardTitle className="text-2xl font-bold">
                      {summary.exams.pendingRegistrationCount}
                      <span className="ml-1.5 text-xs font-normal text-muted-foreground">
                        pendaftaran
                      </span>
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 pt-0">
                    <p className="text-xs text-muted-foreground">
                      Siap dinilai dalam cakupan Anda
                    </p>
                    <Link
                      to="/exams"
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      <span>Buka Ujian &amp; SKS</span>
                      <ArrowRight aria-hidden="true" className="size-3" />
                    </Link>
                  </CardContent>
                </Card>
              )}

              {summary.students && (
                <Card className="shadow-2xs">
                  <CardHeader className="pb-2">
                    <CardDescription className="flex items-center justify-between text-xs font-medium">
                      <span>Santri Aktif</span>
                      <Users
                        aria-hidden="true"
                        className="size-4 text-primary"
                      />
                    </CardDescription>
                    <CardTitle className="text-2xl font-bold">
                      {summary.students.activeStudentCount}
                    </CardTitle>
                  </CardHeader>
                  <CardContent className="space-y-2 pt-0">
                    <p className="text-xs text-muted-foreground">
                      Dalam cakupan asrama Anda
                    </p>
                    <Link
                      to="/students"
                      className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline"
                    >
                      <span>Lihat Daftar Santri</span>
                      <ArrowRight aria-hidden="true" className="size-3" />
                    </Link>
                  </CardContent>
                </Card>
              )}
            </div>
          ) : null}
        </section>
      )}

      {quickActions.length > 0 && (
        <section aria-label="Pintasan cepat" className="space-y-2">
          <h2 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
            Pintasan Cepat
          </h2>
          <div className="flex flex-wrap gap-2">
            {quickActions.map((action) => {
              const Icon = action.icon
              return (
                <Link
                  key={action.to}
                  to={action.to}
                  className={buttonVariants({
                    size: 'sm',
                    variant: action.variant ?? 'outline',
                  })}
                >
                  <Icon aria-hidden="true" className="size-4" />
                  <span>{action.label}</span>
                </Link>
              )
            })}
          </div>
        </section>
      )}

      <SessionWorkspace
        key="overview"
        user={user}
        sessionRequestId={requestId}
        logoutError={logoutError}
        isSubmittingLogout={isSubmittingLogout}
        isSubmittingPassword={isSubmittingPassword}
        onLogout={logout}
        onChangePassword={changePassword}
      />

      {isSystemAdmin && <ServiceStatusCard />}
    </div>
  )
}
