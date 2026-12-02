import {
  Activity,
  BookOpenCheck,
  CalendarClock,
  GraduationCap,
  HeartPulse,
  KeyRound,
  LayoutDashboard,
  LogOut,
  School,
  ShieldCheck,
  Users,
} from 'lucide-react'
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
import { useAuthSession } from '@/features/auth'

const ACTIVE_MENU_ITEMS = [
  {
    title: 'Ringkasan Sesi',
    path: '/',
    icon: LayoutDashboard,
  },
  {
    title: 'Data & Riwayat Santri',
    path: '/students',
    icon: Users,
  },
  {
    title: 'Keamanan & Password',
    path: '/account/security',
    icon: KeyRound,
  },
] as const

const UPCOMING_MODULE_ITEMS = [
  {
    title: 'Asrama, Fan & Kelas',
    slice: 'V0c',
    icon: BookOpenCheck,
  },
  {
    title: 'Jadwal & Absensi',
    slice: 'V1',
    icon: CalendarClock,
  },
  {
    title: 'Keamanan Pondok',
    slice: 'V3',
    icon: ShieldCheck,
  },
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
  {
    title: 'Audit & Monitoring',
    slice: 'V0e',
    icon: Activity,
  },
] as const

export function AppShell() {
  const {
    user,
    logout,
    isSubmittingLogout,
    isSubmittingPassword,
  } = useAuthSession()
  const location = useLocation()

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
                  {ACTIVE_MENU_ITEMS.map((item) => {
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
              <div className="flex items-center gap-3 text-xs text-muted-foreground">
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
            <Outlet />
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  )
}
