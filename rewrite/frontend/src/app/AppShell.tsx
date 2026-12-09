import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Award,
  BarChart3,
  BookOpenCheck,
  CalendarDays,
  CalendarX2,
  ClipboardCheck,
  ClipboardList,
  Clock,
  Crown,
  Edit3,
  Eye,
  GraduationCap,
  HeartPulse,
  KeyRound,
  Layers,
  LayoutDashboard,
  LogOut,
  Plug,
  School,
  Shield,
  ShieldCheck,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
} from 'lucide-react'
import { Suspense } from 'react'
import { Link, Outlet, useLocation } from 'react-router'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Separator } from '@/components/ui/separator'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarProvider,
  SidebarRail,
  SidebarTrigger,
} from '@/components/ui/sidebar'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import {
  SCHEDULE_VIEW_PERMISSIONS,
  TEACHER_VIEW_PERMISSIONS,
} from '@/features/teaching'

const ROLE_CATALOG_PERMISSIONS = [
  'role:view',
  'role:add',
  'role:edit',
] as const

interface NavItem {
  title: string
  path: string
  icon: typeof LayoutDashboard
  isActive?: (pathname: string) => boolean
}

interface NavGroupSection {
  id: string
  label: string
  items: NavItem[]
}

function defaultIsActive(path: string, pathname: string): boolean {
  if (path === '/') {
    return pathname === '/'
  }
  return pathname === path || pathname.startsWith(`${path}/`)
}

export function AppShell() {
  const {
    user,
    logout,
    isSubmittingLogout,
    isSubmittingPassword,
  } = useAuthSession()
  const access = useMyAccess()
  const location = useLocation()

  const canFallbackOnError = access.status === 'error'
  const isReady = access.status === 'ready'
  const hasFullScope =
    isReady &&
    access.allDormitories &&
    access.groupScopes.includes('PUTRA') &&
    access.groupScopes.includes('PUTRI')
  const hasBothGroups =
    isReady &&
    access.groupScopes.includes('PUTRA') &&
    access.groupScopes.includes('PUTRI')

  const visibleMainItems: NavItem[] = [
    {
      title: 'Beranda',
      path: '/',
      icon: LayoutDashboard,
    },
  ]

  const visibleAttendanceItems: NavItem[] = []
  if (
    canFallbackOnError ||
    (isReady && access.hasPermission('attendance', 'view'))
  ) {
    visibleAttendanceItems.push({
      title: 'Isi Absensi',
      path: '/attendance',
      icon: ClipboardCheck,
      isActive: (pathname) =>
        pathname === '/attendance' || pathname.startsWith('/attendance/take/'),
    })
  }
  if (
    canFallbackOnError ||
    (isReady && access.hasPermission('attendance', 'monitor'))
  ) {
    visibleAttendanceItems.push({
      title: 'Monitoring Absensi',
      path: '/attendance/monitor',
      icon: Eye,
    })
  }
  if (
    canFallbackOnError ||
    (isReady && access.hasPermission('attendance', 'correct'))
  ) {
    visibleAttendanceItems.push({
      title: 'Koreksi Absensi',
      path: '/attendance/corrections',
      icon: Edit3,
    })
  }
  if (
    canFallbackOnError ||
    (isReady &&
      (access.hasPermission('attendance', 'view') ||
        access.hasPermission('attendance', 'monitor') ||
        access.hasPermission('attendance', 'correct') ||
        access.hasPermission('teacher', 'view') ||
        access.hasPermission('dormitory.teacher', 'view') ||
        access.hasPermission('dormitory.schedule', 'view') ||
        access.hasPermission('teacher.schedule', 'view')))
  ) {
    visibleAttendanceItems.push({
      title: 'Kehadiran Pengajar',
      path: '/attendance/teachers',
      icon: UserCheck,
    })
  }

  const visibleSecurityItems: NavItem[] = []
  if (
    canFallbackOnError ||
    (isReady && access.hasPermission('security.gate', 'view'))
  ) {
    visibleSecurityItems.push({
      title: 'Keamanan Keluar–Kembali',
      path: '/security/gate-passes',
      icon: ShieldCheck,
    })
  }
  if (
    canFallbackOnError ||
    (isReady && access.hasPermission('health.visit', 'view'))
  ) {
    visibleSecurityItems.push({
      title: 'Kunjungan UKS',
      path: '/health/visits',
      icon: HeartPulse,
    })
  }

  const visibleAcademicItems: NavItem[] = []
  if (
    canFallbackOnError ||
    (isReady && access.hasPermission('student', 'view'))
  ) {
    visibleAcademicItems.push({
      title: 'Data & Riwayat Santri',
      path: '/students',
      icon: Users,
    })
  } else if (isReady && access.hasPermission('student', 'add')) {
    visibleAcademicItems.push({
      title: 'Tambah Santri',
      path: '/students/new',
      icon: UserPlus,
    })
  }
  if (
    canFallbackOnError ||
    (isReady && access.hasPermission('dormitory', 'view'))
  ) {
    visibleAcademicItems.push({
      title: 'Asrama, Fan & Kelas',
      path: '/academic/dormitories',
      icon: BookOpenCheck,
    })
  }
  if (
    canFallbackOnError ||
    (isReady &&
      access.hasPermission('student', 'view') &&
      access.hasPermission('student', 'edit'))
  ) {
    visibleAcademicItems.push({
      title: 'Perpindahan & Kenaikan',
      path: '/academic/enrollments',
      icon: ArrowLeftRight,
    })
  }
  if (
    canFallbackOnError ||
    (isReady && access.hasAnyPermission(TEACHER_VIEW_PERMISSIONS))
  ) {
    visibleAcademicItems.push({
      title: 'Pengajar',
      path: '/teaching/teachers',
      icon: GraduationCap,
    })
  }
  if (
    canFallbackOnError ||
    (isReady && access.hasAnyPermission(SCHEDULE_VIEW_PERMISSIONS))
  ) {
    visibleAcademicItems.push({
      title: 'Jadwal Pelajaran',
      path: '/teaching/schedules',
      icon: CalendarDays,
      isActive: (pathname) => pathname === '/teaching/schedules',
    })
  }
  if (
    canFallbackOnError ||
    (isReady && access.hasPermission('dormitory.schedule', 'view'))
  ) {
    visibleAcademicItems.push({
      title: 'Slot Waktu',
      path: '/teaching/slots',
      icon: Clock,
    })
  }
  if (
    canFallbackOnError ||
    (isReady && access.hasPermission('academic.registration-test', 'view'))
  ) {
    visibleAcademicItems.push({
      title: 'Ujian & Progres SKS',
      path: '/exams',
      icon: Award,
    })
  }

  const visibleReportItems: NavItem[] = []
  if (
    canFallbackOnError ||
    (isReady &&
      (access.hasPermission('report-attend', 'view') ||
        access.hasPermission('dormitory.report', 'view') ||
        access.hasPermission('attendance', 'view')))
  ) {
    visibleReportItems.push({
      title: 'Laporan Akademik',
      path: '/reports',
      icon: BarChart3,
    })
  }
  if (
    canFallbackOnError ||
    (isReady &&
      (access.hasPermission('leadership', 'view') ||
        access.hasPermission('leadership.list', 'view') ||
        access.hasPermission('leadership.term', 'view')))
  ) {
    visibleReportItems.push({
      title: 'Kepengurusan',
      path: '/leadership',
      icon: Crown,
    })
  }
  if (
    canFallbackOnError ||
    (isReady && access.hasPermission('survey', 'manage'))
  ) {
    visibleReportItems.push({
      title: 'Survei & Periode',
      path: '/admin/surveys',
      icon: ClipboardList,
    })
  }

  const visibleAdminItems: NavItem[] = []
  if (canFallbackOnError) {
    visibleAdminItems.push(
      {
        title: 'Manajemen Akun',
        path: '/admin/users',
        icon: UserCog,
      },
      {
        title: 'Manajemen Role',
        path: '/admin/roles',
        icon: Shield,
      },
      {
        title: 'Integrasi & Distribusi',
        path: '/admin/integrations',
        icon: Plug,
      },
      {
        title: 'Audit Aktivitas',
        path: '/admin/audit-events',
        icon: Activity,
      },
      {
        title: 'Monitoring Shadow',
        path: '/admin/shadow',
        icon: Layers,
      },
      {
        title: 'Rekonsiliasi SKS',
        path: '/academic/sks-reconciliation',
        icon: AlertTriangle,
      },
      {
        title: 'Rekonsiliasi Jadwal',
        path: '/teaching/schedules/reconciliation',
        icon: CalendarX2,
      },
    )
  } else if (isReady) {
    if (access.hasPermission('user', 'view')) {
      visibleAdminItems.push({
        title: 'Manajemen Akun',
        path: '/admin/users',
        icon: UserCog,
      })
    } else if (access.hasPermission('user', 'add')) {
      visibleAdminItems.push({
        title: 'Buat Akun',
        path: '/admin/users/new',
        icon: UserPlus,
      })
    }

    if (access.hasAnyPermission(ROLE_CATALOG_PERMISSIONS)) {
      visibleAdminItems.push({
        title: 'Manajemen Role',
        path: '/admin/roles',
        icon: Shield,
      })
    }

    if (access.hasPermission('integration', 'manage') && hasFullScope) {
      visibleAdminItems.push({
        title: 'Integrasi & Distribusi',
        path: '/admin/integrations',
        icon: Plug,
      })
    }

    if (access.hasPermission('audit', 'view') && hasBothGroups) {
      visibleAdminItems.push({
        title: 'Audit Aktivitas',
        path: '/admin/audit-events',
        icon: Activity,
      })
    }

    if (access.hasPermission('shadow', 'monitor') && hasBothGroups) {
      visibleAdminItems.push({
        title: 'Monitoring Shadow',
        path: '/admin/shadow',
        icon: Layers,
      })
    }

    if (access.hasPermission('dormitory', 'view') && hasFullScope) {
      visibleAdminItems.push({
        title: 'Rekonsiliasi SKS',
        path: '/academic/sks-reconciliation',
        icon: AlertTriangle,
      })
    }

    if (access.hasPermission('dormitory.schedule', 'view') && hasFullScope) {
      visibleAdminItems.push({
        title: 'Rekonsiliasi Jadwal',
        path: '/teaching/schedules/reconciliation',
        icon: CalendarX2,
      })
    }
  }

  const navGroups: NavGroupSection[] = [
    {
      id: 'main',
      label: 'Utama',
      items: visibleMainItems,
    },
    {
      id: 'attendance',
      label: 'Absensi & Kehadiran',
      items: visibleAttendanceItems,
    },
    {
      id: 'security-health',
      label: 'Keamanan & UKS',
      items: visibleSecurityItems,
    },
    {
      id: 'academic',
      label: 'Akademik',
      items: visibleAcademicItems,
    },
    {
      id: 'reports-student-affairs',
      label: 'Laporan & Kesiswaan',
      items: visibleReportItems,
    },
    {
      id: 'admin-system',
      label: 'Administrasi & Sistem',
      items: visibleAdminItems,
    },
  ].filter((group) => group.items.length > 0)

  const initials =
    user?.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'OP'

  const isSecurityActive =
    location.pathname === '/account/security' ||
    location.pathname.startsWith('/account/security/')

  return (
    <TooltipProvider>
      <SidebarProvider>
        <Sidebar collapsible="icon">
          <SidebarHeader className="border-b border-sidebar-border p-3">
            <div className="flex items-center gap-2.5">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary text-primary-foreground shadow-xs">
                <School aria-hidden="true" size={17} />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                <span className="truncate font-semibold">SIGAP Akademik</span>
                <span className="truncate text-xs text-muted-foreground">
                  Portal Operasional
                </span>
              </div>
            </div>
          </SidebarHeader>

          <SidebarContent>
            {navGroups.map((group) => (
              <SidebarGroup key={group.id}>
                <SidebarGroupLabel>{group.label}</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {group.items.map((item) => {
                      const Icon = item.icon
                      const isActive = item.isActive
                        ? item.isActive(location.pathname)
                        : defaultIsActive(item.path, location.pathname)
                      return (
                        <SidebarMenuItem key={item.path}>
                          <SidebarMenuButton
                            isActive={isActive}
                            tooltip={item.title}
                            render={<Link to={item.path} />}
                          >
                            <Icon aria-hidden="true" />
                            <span>{item.title}</span>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      )
                    })}
                  </SidebarMenu>
                </SidebarGroupContent>
              </SidebarGroup>
            ))}
          </SidebarContent>

          <SidebarFooter className="border-t border-sidebar-border p-2.5">
            <SidebarMenu>
              <SidebarMenuItem>
                <SidebarMenuButton
                  isActive={isSecurityActive}
                  tooltip="Keamanan & Password"
                  render={<Link to="/account/security" />}
                >
                  <KeyRound aria-hidden="true" />
                  <span>Keamanan &amp; Password</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            </SidebarMenu>
            {user && (
              <>
                <Separator className="my-1.5 group-data-[collapsible=icon]:hidden" />
                <div className="flex items-center justify-between gap-2 px-1 py-0.5">
                  <div className="flex min-w-0 items-center gap-2.5">
                    <div
                      aria-hidden="true"
                      className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary/15 text-xs font-semibold text-primary"
                    >
                      {initials}
                    </div>
                    <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
                      <p className="truncate text-xs font-semibold">
                        {user.name}
                      </p>
                      <p className="truncate font-mono text-[11px] text-muted-foreground">
                        {user.role ? user.role.name : user.username}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Keluar dari sesi"
                    title="Keluar dari sesi"
                    onClick={() => void logout()}
                    disabled={isSubmittingLogout || isSubmittingPassword}
                    className="group-data-[collapsible=icon]:hidden"
                  >
                    <LogOut aria-hidden="true" size={15} />
                  </Button>
                </div>
              </>
            )}
          </SidebarFooter>

          <SidebarRail />
        </Sidebar>

        <SidebarInset>
          <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-card/95 px-4 backdrop-blur-xs sm:px-6">
            <div className="flex items-center gap-2.5">
              <SidebarTrigger className="-ml-1" />
              <Separator orientation="vertical" className="mr-1 h-4" />
              <div className="flex items-center gap-2">
                <span className="text-sm font-semibold">SIGAP</span>
                <Badge variant="secondary" className="text-[11px]">
                  {user?.role ? user.role.name : 'Operasional'}
                </Badge>
              </div>
            </div>

            {user && (
              <div className="flex items-center gap-2.5 text-xs text-muted-foreground">
                {access.status === 'ready' &&
                  (access.groupScopes.length > 0 || access.allDormitories) && (
                    <div className="hidden items-center gap-1 md:flex">
                      {access.groupScopes.map((scope) => (
                        <Badge
                          key={scope}
                          variant="outline"
                          className="h-5 px-1.5 text-[10px]"
                        >
                          {scope === 'PUTRA' ? 'Putra' : 'Putri'}
                        </Badge>
                      ))}
                      {access.allDormitories && (
                        <Badge
                          variant="secondary"
                          className="h-5 px-1.5 text-[10px]"
                        >
                          Semua Asrama
                        </Badge>
                      )}
                    </div>
                  )}
                <span className="hidden sm:inline">
                  Masuk sebagai{' '}
                  <strong className="font-mono text-foreground">
                    {user.username}
                  </strong>
                </span>
              </div>
            )}
          </header>

          <div className="mx-auto w-full max-w-6xl flex-1 p-5 sm:p-8">
            <Suspense
              fallback={
                <div className="p-6 text-sm text-muted-foreground">
                  Memuat halaman...
                </div>
              }
            >
              <Outlet />
            </Suspense>
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  )
}
