import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Award,
  BarChart3,
  BookOpenCheck,
  CalendarDays,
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

interface OperationalNavItem {
  title: string
  path: string
  icon: typeof LayoutDashboard
}

interface AdminNavItem {
  title: string
  path: string
  icon: typeof UserCog
}

const UPCOMING_MODULE_ITEMS = [
  {
    title: 'Unit Kesehatan (UKS)',
    slice: 'V4',
    icon: HeartPulse,
  },
  {
    title: 'Ujian & Progres SKS',
    slice: 'V5',
    icon: GraduationCap,
  },
] as const

export function AppShell() {
  const {
    user,
    logout,
    isSubmittingLogout,
    isSubmittingPassword,
  } = useAuthSession()
  const access = useMyAccess()
  const location = useLocation()

  const visibleOperationalItems: OperationalNavItem[] = [
    {
      title: 'Ringkasan Sesi',
      path: '/',
      icon: LayoutDashboard,
    },
  ]

  if (access.status !== 'ready' || access.hasPermission('student', 'view')) {
    visibleOperationalItems.push({
      title: 'Data & Riwayat Santri',
      path: '/students',
      icon: Users,
    })
  } else if (access.hasPermission('student', 'add')) {
    visibleOperationalItems.push({
      title: 'Tambah Santri',
      path: '/students/new',
      icon: UserPlus,
    })
  }

  if (access.status !== 'ready' || access.hasPermission('dormitory', 'view')) {
    visibleOperationalItems.push({
      title: 'Asrama, Fan & Kelas',
      path: '/academic/dormitories',
      icon: BookOpenCheck,
    })
  }

  if (
    access.status === 'error' ||
    (access.status === 'ready' &&
      access.hasPermission('student', 'view') &&
      access.hasPermission('student', 'edit'))
  ) {
    visibleOperationalItems.push({
      title: 'Perpindahan & Kenaikan',
      path: '/academic/enrollments',
      icon: ArrowLeftRight,
    })
  }

  if (
    access.status === 'error' ||
    (access.status === 'ready' &&
      access.hasPermission('dormitory', 'view') &&
      access.allDormitories &&
      access.groupScopes.includes('PUTRA') &&
      access.groupScopes.includes('PUTRI'))
  ) {
    visibleOperationalItems.push({
      title: 'Rekonsiliasi SKS',
      path: '/academic/sks-reconciliation',
      icon: AlertTriangle,
    })
  }

  visibleOperationalItems.push({
    title: 'Keamanan & Password',
    path: '/account/security',
    icon: KeyRound,
  })

  const visibleTeachingItems: OperationalNavItem[] = []
  if (
    access.status !== 'ready' ||
    access.hasAnyPermission(TEACHER_VIEW_PERMISSIONS)
  ) {
    visibleTeachingItems.push({
      title: 'Pengajar',
      path: '/teaching/teachers',
      icon: GraduationCap,
    })
  }
  if (
    access.status === 'error' ||
    (access.status === 'ready' &&
      access.hasPermission('dormitory.schedule', 'view'))
  ) {
    visibleTeachingItems.push({
      title: 'Slot Waktu',
      path: '/teaching/slots',
      icon: Clock,
    })
  }
  if (
    access.status !== 'ready' ||
    access.hasAnyPermission(SCHEDULE_VIEW_PERMISSIONS)
  ) {
    visibleTeachingItems.push({
      title: 'Jadwal Pelajaran',
      path: '/teaching/schedules',
      icon: CalendarDays,
    })
  }
  if (
    access.status === 'error' ||
    (access.status === 'ready' &&
      access.hasPermission('dormitory.schedule', 'view') &&
      access.allDormitories &&
      access.groupScopes.includes('PUTRA') &&
      access.groupScopes.includes('PUTRI'))
  ) {
    visibleTeachingItems.push({
      title: 'Rekonsiliasi Jadwal',
      path: '/teaching/schedules/reconciliation',
      icon: AlertTriangle,
    })
  }

  if (
    access.status === 'error' ||
    (access.status === 'ready' &&
      access.hasPermission('academic.registration-test', 'view'))
  ) {
    visibleTeachingItems.push({
      title: 'Ujian & Progres SKS',
      path: '/exams',
      icon: Award,
    })
  }

  if (
    access.status === 'error' ||
    (access.status === 'ready' &&
      (access.hasPermission('report-attend', 'view') ||
        access.hasPermission('dormitory.report', 'view') ||
        access.hasPermission('attendance', 'view')))
  ) {
    visibleTeachingItems.push({
      title: 'Laporan Akademik',
      path: '/reports',
      icon: BarChart3,
    })
  }

  if (
    access.status === 'error' ||
    (access.status === 'ready' &&
      (access.hasPermission('leadership', 'view') ||
        access.hasPermission('leadership.list', 'view') ||
        access.hasPermission('leadership.term', 'view')))
  ) {
    visibleTeachingItems.push({
      title: 'Kepengurusan',
      path: '/leadership',
      icon: Crown,
    })
  }

  if (
    access.status === 'error' ||
    (access.status === 'ready' && access.hasPermission('survey', 'manage'))
  ) {
    visibleTeachingItems.push({
      title: 'Survei & Periode',
      path: '/admin/surveys',
      icon: ClipboardList,
    })
  }

  const visibleAttendanceItems: OperationalNavItem[] = []
  if (
    access.status === 'error' ||
    (access.status === 'ready' && access.hasPermission('attendance', 'view'))
  ) {
    visibleAttendanceItems.push({
      title: 'Isi Absensi',
      path: '/attendance',
      icon: ClipboardCheck,
    })
  }
  if (
    access.status === 'error' ||
    (access.status === 'ready' && access.hasPermission('attendance', 'correct'))
  ) {
    visibleAttendanceItems.push({
      title: 'Koreksi Absensi',
      path: '/attendance/corrections',
      icon: Edit3,
    })
  }
  if (
    access.status === 'error' ||
    (access.status === 'ready' && access.hasPermission('attendance', 'monitor'))
  ) {
    visibleAttendanceItems.push({
      title: 'Monitoring Absensi',
      path: '/attendance/monitor',
      icon: Eye,
    })
  }
  if (
    access.status === 'error' ||
    (access.status === 'ready' &&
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

  const visibleSecurityItems: OperationalNavItem[] = []
  if (
    access.status === 'error' ||
    (access.status === 'ready' && access.hasPermission('security.gate', 'view'))
  ) {
    visibleSecurityItems.push({
      title: 'Keamanan Keluar–Kembali',
      path: '/security/gate-passes',
      icon: ShieldCheck,
    })
  }
  if (
    access.status === 'error' ||
    (access.status === 'ready' && access.hasPermission('health.visit', 'view'))
  ) {
    visibleSecurityItems.push({
      title: 'Kunjungan UKS',
      path: '/health/visits',
      icon: HeartPulse,
    })
  }

  const visibleAdminItems: AdminNavItem[] = []
  if (access.status === 'error') {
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
        title: 'Integrasi & Distribusi',
        path: '/admin/integrations',
        icon: KeyRound,
      },
    )
  } else if (access.status === 'ready') {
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

    if (
      access.hasPermission('audit', 'view') &&
      access.groupScopes.includes('PUTRA') &&
      access.groupScopes.includes('PUTRI')
    ) {
      visibleAdminItems.push({
        title: 'Audit Aktivitas',
        path: '/admin/audit-events',
        icon: Activity,
      })
    }

    if (
      access.hasPermission('shadow', 'monitor') &&
      access.groupScopes.includes('PUTRA') &&
      access.groupScopes.includes('PUTRI')
    ) {
      visibleAdminItems.push({
        title: 'Monitoring Shadow',
        path: '/admin/shadow',
        icon: Layers,
      })
    }

    if (
      access.hasPermission('integration', 'manage') &&
      access.allDormitories &&
      access.groupScopes.includes('PUTRA') &&
      access.groupScopes.includes('PUTRI')
    ) {
      visibleAdminItems.push({
        title: 'Integrasi & Distribusi',
        path: '/admin/integrations',
        icon: KeyRound,
      })
    }
  }

  const initials =
    user?.name
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase() ?? '')
      .join('') || 'OP'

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
            <SidebarGroup>
              <SidebarGroupLabel>Menu Operasional</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {visibleOperationalItems.map((item) => {
                    const Icon = item.icon
                    const isActive =
                      item.path === '/'
                        ? location.pathname === '/'
                        : location.pathname === item.path ||
                          location.pathname.startsWith(`${item.path}/`)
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

            {visibleTeachingItems.length > 0 && (
              <SidebarGroup>
                <SidebarGroupLabel>Pengajaran &amp; Jadwal</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {visibleTeachingItems.map((item) => {
                      const Icon = item.icon
                      const isActive =
                        item.path === '/teaching/schedules'
                          ? location.pathname === '/teaching/schedules'
                          : location.pathname === item.path ||
                            location.pathname.startsWith(`${item.path}/`)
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
            )}

            {visibleAttendanceItems.length > 0 && (
              <SidebarGroup>
                <SidebarGroupLabel>Absensi</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {visibleAttendanceItems.map((item) => {
                      const Icon = item.icon
                      const isActive =
                        item.path === '/attendance'
                          ? location.pathname === '/attendance' ||
                            location.pathname.startsWith('/attendance/take/')
                          : location.pathname === item.path ||
                            location.pathname.startsWith(`${item.path}/`)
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
            )}

            {visibleSecurityItems.length > 0 && (
              <SidebarGroup>
                <SidebarGroupLabel>Keamanan &amp; UKS</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {visibleSecurityItems.map((item) => {
                      const Icon = item.icon
                      const isActive =
                        location.pathname === item.path ||
                        location.pathname.startsWith(`${item.path}/`)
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
            )}

            {visibleAdminItems.length > 0 && (
              <SidebarGroup>
                <SidebarGroupLabel>Administrasi Akses</SidebarGroupLabel>
                <SidebarGroupContent>
                  <SidebarMenu>
                    {visibleAdminItems.map((item) => {
                      const Icon = item.icon
                      const isActive =
                        location.pathname === item.path ||
                        location.pathname.startsWith(`${item.path}/`)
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
            )}

            <SidebarGroup className="group-data-[collapsible=icon]:hidden">
              <SidebarGroupLabel>Modul Akademik & Pondok</SidebarGroupLabel>
              <SidebarGroupContent>
                <SidebarMenu>
                  {UPCOMING_MODULE_ITEMS.map((item) => {
                    const Icon = item.icon
                    return (
                      <SidebarMenuItem key={item.title}>
                        <SidebarMenuButton
                          disabled
                          className="cursor-not-allowed opacity-65"
                        >
                          <Icon aria-hidden="true" />
                          <span className="flex-1 truncate">{item.title}</span>
                          <Badge
                            variant="outline"
                            className="ml-auto h-4 px-1.5 font-mono text-[10px]"
                          >
                            {item.slice}
                          </Badge>
                        </SidebarMenuButton>
                      </SidebarMenuItem>
                    )
                  })}
                </SidebarMenu>
              </SidebarGroupContent>
            </SidebarGroup>
          </SidebarContent>

          <SidebarFooter className="border-t border-sidebar-border p-3">
            {user && (
              <div className="flex items-center justify-between gap-2">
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
