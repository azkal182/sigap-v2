import {
  Activity,
  AlertTriangle,
  ArrowLeftRight,
  Award,
  BarChart3,
  BookOpenCheck,
  CalendarDays,
  CalendarX2,
  ChevronDown,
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
  Moon,
  Plug,
  School,
  Shield,
  ShieldCheck,
  Sun,
  UserCheck,
  UserCog,
  UserPlus,
  Users,
} from 'lucide-react'
import { Suspense, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate } from 'react-router'
import { ConfirmDialog } from '@/components/shared'
import { useAppTheme } from '@/lib/theme-context'
import { Badge } from '@/components/ui/badge'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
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

function formatRoleLabel(roleName?: string | null): string {
  if (!roleName) return 'Operasional'
  if (roleName.startsWith('LOCAL_PREVIEW_')) return 'Admin Pratinjau'
  switch (roleName) {
    case 'ADMIN':
      return 'Admin'
    case 'PENGAJAR':
      return 'Pengajar'
    case 'KEAMANAN':
      return 'Keamanan'
    case 'KESEHATAN':
      return 'UKS / Kesehatan'
    case 'ACADEMIC':
      return 'Akademik'
    case 'OPERATOR_DORM':
      return 'Operator Asrama'
    case 'OPERATOR_PUSAT':
      return 'Operator Pusat'
    case 'TIMDIS_DORM':
      return 'Tim Disiplin'
    case 'KEPDAR':
      return 'Kepala Daerah'
    default:
      return roleName
  }
}

function resolveActiveTrail(
  pathname: string,
  navGroups: NavGroupSection[],
): { groupLabel: string; pageTitle: string } {
  if (pathname === '/account/security') {
    return { groupLabel: 'Akun', pageTitle: 'Keamanan & Password' }
  }
  if (pathname.startsWith('/attendance/take/')) {
    return { groupLabel: 'Absensi & Kehadiran', pageTitle: 'Pengisian Absensi' }
  }
  if (pathname === '/students/new') {
    return { groupLabel: 'Akademik', pageTitle: 'Tambah Santri' }
  }
  if (pathname.startsWith('/students/')) {
    return { groupLabel: 'Akademik', pageTitle: 'Detail Santri' }
  }
  for (const group of navGroups) {
    for (const item of group.items) {
      const matched = item.isActive
        ? item.isActive(pathname)
        : defaultIsActive(item.path, pathname)
      if (matched) {
        return { groupLabel: group.label, pageTitle: item.title }
      }
    }
  }
  return { groupLabel: 'SIGAP', pageTitle: 'Portal Operasional' }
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
  const navigate = useNavigate()
  const { theme, toggleTheme } = useAppTheme()
  const [confirmLogoutOpen, setConfirmLogoutOpen] = useState(false)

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
        <Sidebar variant="inset" collapsible="icon">
          <SidebarHeader className="p-3">
            <div className="flex items-center gap-2.5 rounded-lg bg-sidebar-accent/70 px-2.5 py-2">
              <div className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground shadow-xs">
                <School aria-hidden="true" size={17} />
              </div>
              <div className="grid flex-1 text-left text-sm leading-tight group-data-[collapsible=icon]:hidden">
                <span className="truncate font-semibold">SIGAP Akademik</span>
                <span className="truncate text-xs text-sidebar-foreground/70">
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
                      className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-sidebar-primary text-xs font-semibold text-sidebar-primary-foreground"
                    >
                      {initials}
                    </div>
                    <div className="min-w-0 flex-1 group-data-[collapsible=icon]:hidden">
                      <p className="truncate text-xs font-semibold">
                        {user.name}
                      </p>
                      <p className="truncate text-[11px] text-sidebar-foreground/70">
                        {formatRoleLabel(user.role?.name)}
                      </p>
                    </div>
                  </div>
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label="Keluar dari sesi"
                    title="Keluar dari sesi"
                    onClick={() => setConfirmLogoutOpen(true)}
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
          {(() => {
            const trail = resolveActiveTrail(location.pathname, navGroups)
            const isDark = theme === 'dark'
            const roleLabel = formatRoleLabel(user?.role?.name)

            return (
              <header className="sticky top-0 z-10 flex h-14 shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-background/95 px-4 backdrop-blur-xs sm:px-6 md:rounded-t-xl">
                <div className="flex min-w-0 items-center gap-2.5">
                  <SidebarTrigger className="-ml-1 shrink-0" />
                  <Separator orientation="vertical" className="mr-0.5 h-4" />
                  <Breadcrumb className="min-w-0">
                    <BreadcrumbList className="flex-nowrap">
                      <BreadcrumbItem className="hidden sm:inline-flex">
                        <span className="truncate text-xs text-muted-foreground">
                          {trail.groupLabel}
                        </span>
                      </BreadcrumbItem>
                      <BreadcrumbSeparator className="hidden sm:inline-flex" />
                      <BreadcrumbItem className="min-w-0">
                        <BreadcrumbPage className="truncate text-sm font-semibold">
                          {trail.pageTitle}
                        </BreadcrumbPage>
                      </BreadcrumbItem>
                    </BreadcrumbList>
                  </Breadcrumb>
                </div>

                <div className="flex shrink-0 items-center gap-2">
                  {user &&
                    access.status === 'ready' &&
                    (access.groupScopes.length > 0 ||
                      access.allDormitories) && (
                      <div className="hidden items-center gap-1 lg:flex">
                        {access.groupScopes.map((scope) => (
                          <Badge
                            key={scope}
                            variant="outline"
                            className="h-5 px-2 text-[10px]"
                          >
                            {scope === 'PUTRA' ? 'Putra' : 'Putri'}
                          </Badge>
                        ))}
                        {access.allDormitories && (
                          <Badge
                            variant="secondary"
                            className="h-5 px-2 text-[10px]"
                          >
                            Semua Asrama
                          </Badge>
                        )}
                      </div>
                    )}

                  <Button
                    type="button"
                    size="icon-sm"
                    variant="ghost"
                    aria-label={
                      isDark ? 'Ubah ke mode terang' : 'Ubah ke mode gelap'
                    }
                    title={isDark ? 'Mode terang' : 'Mode gelap'}
                    onClick={toggleTheme}
                  >
                    {isDark ? (
                      <Sun aria-hidden="true" className="size-4" />
                    ) : (
                      <Moon aria-hidden="true" className="size-4" />
                    )}
                  </Button>

                  {user && (
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        aria-label="Menu akun pengguna"
                        className="inline-flex h-9 items-center gap-2 rounded-full border border-border/80 bg-background py-1 pr-2.5 pl-1 text-left transition-colors hover:bg-muted/70 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                      >
                        <span
                          aria-hidden="true"
                          className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary text-[11px] font-semibold text-primary-foreground"
                        >
                          {initials}
                        </span>
                        <span className="hidden max-w-36 flex-col leading-tight sm:flex">
                          <span className="truncate text-xs font-semibold text-foreground">
                            {user.name}
                          </span>
                          <span className="truncate text-[10px] text-muted-foreground">
                            {roleLabel}
                          </span>
                        </span>
                        <ChevronDown
                          aria-hidden="true"
                          className="hidden size-3.5 text-muted-foreground sm:block"
                        />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="w-60">
                        <DropdownMenuGroup>
                          <DropdownMenuLabel className="space-y-1 py-2">
                            <p className="truncate text-sm font-semibold text-foreground">
                              {user.name}
                            </p>
                            <p className="truncate font-mono text-[11px] font-normal text-muted-foreground">
                              @{user.username} · {roleLabel}
                            </p>
                            {access.status === 'ready' &&
                              (access.groupScopes.length > 0 ||
                                access.allDormitories) && (
                                <div className="flex flex-wrap gap-1 pt-1">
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
                          </DropdownMenuLabel>
                        </DropdownMenuGroup>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          onClick={() => void navigate('/account/security')}
                        >
                          <KeyRound aria-hidden="true" />
                          <span>Keamanan &amp; Password</span>
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          disabled={isSubmittingLogout || isSubmittingPassword}
                          onClick={() => setConfirmLogoutOpen(true)}
                        >
                          <LogOut aria-hidden="true" />
                          <span>Keluar dari Sesi</span>
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  )}
                </div>
              </header>
            )
          })()}

          <ConfirmDialog
            open={confirmLogoutOpen}
            onOpenChange={setConfirmLogoutOpen}
            title="Keluar dari Sesi?"
            description="Sesi kerja Anda akan diakhiri dan Anda perlu masuk kembali untuk mengakses SIGAP."
            confirmLabel="Ya, Keluar"
            variant="destructive"
            isPending={isSubmittingLogout}
            onConfirm={async () => {
              setConfirmLogoutOpen(false)
              await logout()
            }}
          />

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
