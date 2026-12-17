import {
  AlertCircle,
  BarChart3,
  Building2,
  ChevronDown,
  Download,
  FileArchive,
  FileText,
  Loader2,
  RefreshCw,
  Target,
  Users,
  X,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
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
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import { ApiClientError } from '@/lib/api-client'
import {
  fetchAcademicProgressReport,
  fetchAttendanceReport,
  fetchHomeroomReport,
  homeroomZipUrl,
  studentMonthlyPdfUrl,
  type AcademicProgressReportData,
  type AttendanceReportData,
  type HomeroomReportData,
} from '../api/reports'

type ReportTab = 'attendance' | 'progress' | 'homeroom'

function targetBadge(status: 'AMAN' | 'WASPADA' | 'TELAT') {
  if (status === 'TELAT') {
    return <Badge variant="destructive">Telat</Badge>
  }
  if (status === 'WASPADA') {
    return (
      <Badge
        variant="outline"
        className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
      >
        Waspada
      </Badge>
    )
  }
  return (
    <Badge
      variant="outline"
      className="border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
    >
      Aman
    </Badge>
  )
}

export function AcademicReportsPage() {
  const { refreshSession } = useAuthSession()
  const { status: accessStatus, hasPermission } = useMyAccess()

  const canFallbackOnError = accessStatus === 'error'
  const isAccessReady = accessStatus === 'ready'
  const canViewAttendance =
    canFallbackOnError ||
    (isAccessReady && hasPermission('report-attend', 'view'))
  const canViewProgress =
    canFallbackOnError ||
    (isAccessReady && hasPermission('dormitory.report', 'view'))
  const canViewHomeroom =
    canFallbackOnError ||
    (isAccessReady &&
      (hasPermission('dormitory.report', 'view') ||
        hasPermission('attendance', 'view')))
  const hasAnyReportAccess =
    canViewAttendance || canViewProgress || canViewHomeroom

  const [tab, setTab] = useState<ReportTab>('attendance')
  const activeTab: ReportTab =
    (tab === 'attendance' && canViewAttendance) ||
    (tab === 'progress' && canViewProgress) ||
    (tab === 'homeroom' && canViewHomeroom)
      ? tab
      : canViewAttendance
        ? 'attendance'
        : canViewProgress
          ? 'progress'
          : 'homeroom'

  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [month, setMonth] = useState('')
  const [selectedClassId, setSelectedClassId] = useState('')
  const [selectedProgressDormIds, setSelectedProgressDormIds] = useState<
    string[]
  >([])
  const [progressDormOptions, setProgressDormOptions] = useState<
    Array<{
      dormitoryId: string
      dormitoryName: string
      groupScope: string
    }>
  >([])

  const [reloadTick, setReloadTick] = useState(0)
  const [appliedDateFrom, setAppliedDateFrom] = useState('')
  const [appliedDateTo, setAppliedDateTo] = useState('')
  const [appliedMonth, setAppliedMonth] = useState('')
  const [appliedClassId, setAppliedClassId] = useState('')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [homeroomUnavailableNote, setHomeroomUnavailableNote] = useState<
    string | null
  >(null)
  const [attData, setAttData] = useState<AttendanceReportData | null>(null)
  const [progData, setProgData] = useState<AcademicProgressReportData | null>(
    null,
  )
  const [homeData, setHomeData] = useState<HomeroomReportData | null>(null)

  const triggerReload = useCallback(() => {
    setLoading(true)
    setError(null)
    setAppliedDateFrom(dateFrom)
    setAppliedDateTo(dateTo)
    setAppliedMonth(month)
    setAppliedClassId(selectedClassId)
    setReloadTick((n) => n + 1)
  }, [dateFrom, dateTo, month, selectedClassId])

  useEffect(() => {
    if (accessStatus === 'loading' || !hasAnyReportAccess) {
      return
    }
    const controller = new AbortController()
    let active = true
    const run = async () => {
      try {
        if (activeTab === 'attendance') {
          const res = await fetchAttendanceReport(
            {
              dateFrom: appliedDateFrom || undefined,
              dateTo: appliedDateTo || undefined,
            },
            controller.signal,
          )
          if (!active) return
          setAttData(res.data)
          setDateFrom((prev) => prev || res.data.dateFrom)
          setDateTo((prev) => prev || res.data.dateTo)
        } else if (activeTab === 'progress') {
          const res = await fetchAcademicProgressReport(
            {
              dormitoryIds:
                selectedProgressDormIds.length > 0
                  ? selectedProgressDormIds
                  : undefined,
            },
            controller.signal,
          )
          if (!active) return
          setProgData(res.data)
          setProgressDormOptions((prev) => {
            const byId = new Map(prev.map((d) => [d.dormitoryId, d]))
            for (const d of res.data.byDormitory) {
              byId.set(d.dormitoryId, {
                dormitoryId: d.dormitoryId,
                dormitoryName: d.dormitoryName,
                groupScope: d.groupScope,
              })
            }
            return Array.from(byId.values()).sort((a, b) =>
              a.dormitoryName.localeCompare(b.dormitoryName, 'id'),
            )
          })
        } else {
          const res = await fetchHomeroomReport(
            {
              classId: appliedClassId || undefined,
              month: appliedMonth || undefined,
            },
            controller.signal,
          )
          if (!active) return
          setHomeData(res.data)
          setMonth((prev) => prev || res.data.month)
          setSelectedClassId((prev) => prev || res.data.selectedClassId || '')
        }
        if (active) {
          setError(null)
          setHomeroomUnavailableNote(null)
        }
      } catch (err) {
        if (
          !active ||
          controller.signal.aborted ||
          (err instanceof DOMException && err.name === 'AbortError')
        ) {
          return
        }
        if (err instanceof ApiClientError) {
          if (err.status === 401) {
            void refreshSession()
            return
          }
          if (
            err.status === 403 &&
            activeTab === 'homeroom' &&
            !canViewProgress
          ) {
            setError(null)
            setHomeroomUnavailableNote(
              'Anda tidak tercatat sebagai wali kelas aktif pada bulan ini. Laporan Wali Kelas hanya tersedia bagi wali kelas aktif atau petugas berizin laporan asrama.',
            )
            return
          }
          setError(`${err.message} (${err.code})`)
        } else {
          setError('Gagal memuat laporan akademik.')
        }
      } finally {
        if (active) setLoading(false)
      }
    }
    void run()
    return () => {
      active = false
      controller.abort()
    }
  }, [
    accessStatus,
    hasAnyReportAccess,
    canViewProgress,
    activeTab,
    appliedDateFrom,
    appliedDateTo,
    appliedMonth,
    appliedClassId,
    selectedProgressDormIds,
    reloadTick,
    refreshSession,
  ])

  const toggleProgressDorm = useCallback((dormId: string) => {
    setLoading(true)
    setError(null)
    setSelectedProgressDormIds((prev) =>
      prev.includes(dormId)
        ? prev.filter((id) => id !== dormId)
        : [...prev, dormId],
    )
  }, [])

  const clearProgressDorms = useCallback(() => {
    setLoading(true)
    setError(null)
    setSelectedProgressDormIds([])
  }, [])

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            LAPORAN AKADEMIK
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Dashboard &amp; Laporan Akademik
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Rekap kehadiran (operasional + legacy), status target &amp; progres
            SKS, laporan wali kelas, serta unduhan rapor PDF dan arsip ZIP.
          </p>
        </div>

        {hasAnyReportAccess && (
          <Tabs
            value={activeTab}
            onValueChange={(next) => {
              setLoading(true)
              setError(null)
              setHomeroomUnavailableNote(null)
              setTab(next as typeof tab)
            }}
          >
            <TabsList className="h-auto flex-wrap">
              {canViewAttendance && (
                <TabsTrigger value="attendance">
                  <BarChart3 aria-hidden="true" className="size-3.5" />
                  Kehadiran
                </TabsTrigger>
              )}
              {canViewProgress && (
                <TabsTrigger value="progress">
                  <Target aria-hidden="true" className="size-3.5" />
                  Target &amp; SKS
                </TabsTrigger>
              )}
              {canViewHomeroom && (
                <TabsTrigger value="homeroom">
                  <Users aria-hidden="true" className="size-3.5" />
                  Wali Kelas &amp; Rapor
                </TabsTrigger>
              )}
            </TabsList>
          </Tabs>
        )}
      </div>

      {accessStatus !== 'loading' && !hasAnyReportAccess && (
        <Alert
          variant="destructive"
          className="border-destructive/30 bg-destructive/5"
        >
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Akses Laporan Tidak Tersedia</AlertTitle>
          <AlertDescription>
            Akun Anda belum memiliki izin untuk membuka laporan kehadiran,
            progres SKS, atau rapor wali kelas.
          </AlertDescription>
        </Alert>
      )}

      {error && (
        <Alert
          variant="destructive"
          className="border-destructive/30 bg-destructive/5"
        >
          <AlertCircle aria-hidden="true" />
          <AlertTitle>Gagal Memuat Laporan</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      {homeroomUnavailableNote && (
        <Alert className="bg-muted/40">
          <Users aria-hidden="true" />
          <AlertTitle>Laporan Wali Kelas Tidak Tersedia</AlertTitle>
          <AlertDescription>{homeroomUnavailableNote}</AlertDescription>
        </Alert>
      )}

      {hasAnyReportAccess && activeTab === 'attendance' && (
        <Card>
          <CardHeader className="border-b border-border/70">
            <div>
              <CardTitle className="text-base">
                Rekap Kehadiran Santri
              </CardTitle>
              <CardDescription>
                Gabungan absensi operasional baru dan arsip legacy sesuai
                cakupan asrama Anda.
              </CardDescription>
            </div>
            <CardAction>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loading}
                onClick={triggerReload}
              >
                <RefreshCw
                  aria-hidden="true"
                  size={14}
                  className={loading ? 'animate-spin' : undefined}
                />
                Muat Ulang
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            <div className="grid gap-3 rounded-xl border border-border/70 bg-muted/15 p-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="rep-att-from" className="text-xs">
                  Dari Tanggal (WIB)
                </Label>
                <Input
                  id="rep-att-from"
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="rep-att-to" className="text-xs">
                  Sampai Tanggal (WIB)
                </Label>
                <Input
                  id="rep-att-to"
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </div>
              <div className="flex items-end">
                <Button
                  type="button"
                  size="sm"
                  disabled={loading}
                  onClick={triggerReload}
                  className="w-full sm:w-auto"
                >
                  Terapkan Rentang
                </Button>
              </div>
            </div>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2
                  aria-hidden="true"
                  size={16}
                  className="animate-spin"
                />
                Menghitung rekap kehadiran…
              </div>
            ) : attData ? (
              <>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5 sm:gap-3">
                  <div className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">
                      Total Catatan
                    </p>
                    <p className="text-lg font-semibold">
                      {attData.summary.totalRecords}
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">Hadir</p>
                    <p className="text-lg font-semibold text-emerald-700 dark:text-emerald-300">
                      {attData.summary.present} (
                      {attData.summary.attendancePercent}%)
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">Sakit</p>
                    <p className="text-lg font-semibold">
                      {attData.summary.sick}
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">Izin</p>
                    <p className="text-lg font-semibold">
                      {attData.summary.permit}
                    </p>
                  </div>
                  <div className="col-span-2 rounded-lg border p-3 sm:col-span-1">
                    <p className="text-xs text-muted-foreground">Alpa</p>
                    <p className="text-lg font-semibold text-destructive">
                      {attData.summary.absent}
                    </p>
                  </div>
                </div>

                {/* Mobile cards */}
                <div className="space-y-2.5 md:hidden">
                  {attData.byDormitory.length === 0 ? (
                    <p className="rounded-lg border py-6 text-center text-xs text-muted-foreground">
                      Belum ada catatan kehadiran pada rentang tanggal ini.
                    </p>
                  ) : (
                    attData.byDormitory.map((row) => (
                      <div
                        key={row.dormitoryId}
                        className="space-y-2 rounded-xl border border-border/70 p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">
                              {row.dormitoryName}
                            </p>
                            <Badge variant="outline" className="mt-1 text-[10px]">
                              {row.groupScope === 'PUTRI' ? 'Putri' : 'Putra'}
                            </Badge>
                          </div>
                          <div className="text-right">
                            <p className="text-base font-bold text-primary">
                              {row.attendancePercent}%
                            </p>
                            <p className="text-[11px] text-muted-foreground">
                              {row.totalRecords} sesi
                            </p>
                          </div>
                        </div>
                        <div className="grid grid-cols-4 gap-1.5 rounded-lg bg-muted/30 p-2 text-center text-xs">
                          <div>
                            <p className="text-[10px] text-muted-foreground">
                              Hadir
                            </p>
                            <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                              {row.present}
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] text-muted-foreground">
                              Sakit
                            </p>
                            <p className="font-semibold">{row.sick}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-muted-foreground">
                              Izin
                            </p>
                            <p className="font-semibold">{row.permit}</p>
                          </div>
                          <div>
                            <p className="text-[10px] text-muted-foreground">
                              Alpa
                            </p>
                            <p className="font-semibold text-destructive">
                              {row.absent}
                            </p>
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                {/* Desktop table */}
                <div className="hidden overflow-x-auto md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Asrama</TableHead>
                        <TableHead>Total</TableHead>
                        <TableHead>Hadir</TableHead>
                        <TableHead>Sakit</TableHead>
                        <TableHead>Izin</TableHead>
                        <TableHead>Alpa</TableHead>
                        <TableHead>% Hadir</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {attData.byDormitory.map((row) => (
                        <TableRow key={row.dormitoryId}>
                          <TableCell className="text-xs font-medium">
                            {row.dormitoryName} ({row.groupScope})
                          </TableCell>
                          <TableCell className="text-xs">
                            {row.totalRecords}
                          </TableCell>
                          <TableCell className="text-xs">
                            {row.present}
                          </TableCell>
                          <TableCell className="text-xs">{row.sick}</TableCell>
                          <TableCell className="text-xs">
                            {row.permit}
                          </TableCell>
                          <TableCell className="text-xs">
                            {row.absent}
                          </TableCell>
                          <TableCell className="text-xs font-semibold">
                            {row.attendancePercent}%
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </>
            ) : null}
          </CardContent>
        </Card>
      )}

      {hasAnyReportAccess && activeTab === 'progress' && (
        <Card>
          <CardHeader className="border-b border-border/70">
            <div>
              <CardTitle className="text-base">
                Laporan Target Hari &amp; Progres SKS
              </CardTitle>
              <CardDescription>
                Status target: Aman (&lt;70%), Waspada (&ge;70%), Telat
                (&ge;100% target hari fan). Progres dihitung dari SKS lulus.
              </CardDescription>
            </div>
            <CardAction>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loading}
                onClick={triggerReload}
              >
                <RefreshCw
                  aria-hidden="true"
                  size={14}
                  className={loading ? 'animate-spin' : undefined}
                />
                Muat Ulang
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            <div className="flex flex-col gap-2.5 rounded-xl border border-border/70 bg-muted/15 p-3 sm:flex-row sm:flex-wrap sm:items-center">
              <div className="flex flex-col gap-1.5 sm:flex-row sm:items-center sm:gap-2">
                <Label className="text-xs font-medium text-muted-foreground">
                  Filter Asrama
                </Label>
                <DropdownMenu>
                  <DropdownMenuTrigger
                    render={
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={loading && progressDormOptions.length === 0}
                        className="h-9 w-full justify-between gap-1.5 sm:h-8 sm:w-auto sm:justify-start"
                      />
                    }
                  >
                    <span className="flex items-center gap-1.5">
                      <Building2 aria-hidden="true" size={14} />
                      {selectedProgressDormIds.length === 0
                        ? 'Semua Asrama'
                        : `${selectedProgressDormIds.length} Asrama dipilih`}
                    </span>
                    <ChevronDown
                      aria-hidden="true"
                      size={14}
                      className="text-muted-foreground"
                    />
                  </DropdownMenuTrigger>
                  <DropdownMenuContent
                    align="start"
                    className="max-h-72 w-64 overflow-y-auto"
                  >
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>
                        Pilih Satu atau Lebih Asrama
                      </DropdownMenuLabel>
                      {progressDormOptions.length === 0 ? (
                        <DropdownMenuItem disabled>
                          Belum ada daftar asrama
                        </DropdownMenuItem>
                      ) : (
                        progressDormOptions.map((dorm) => (
                          <DropdownMenuCheckboxItem
                            key={dorm.dormitoryId}
                            checked={selectedProgressDormIds.includes(
                              dorm.dormitoryId,
                            )}
                            onCheckedChange={() =>
                              toggleProgressDorm(dorm.dormitoryId)
                            }
                          >
                            <span className="truncate">
                              {dorm.dormitoryName}
                            </span>
                            <span className="ml-auto text-[11px] text-muted-foreground">
                              {dorm.groupScope === 'PUTRI' ? 'Putri' : 'Putra'}
                            </span>
                          </DropdownMenuCheckboxItem>
                        ))
                      )}
                    </DropdownMenuGroup>
                    {selectedProgressDormIds.length > 0 && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={clearProgressDorms}>
                          Tampilkan Semua Asrama
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>

              {selectedProgressDormIds.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {selectedProgressDormIds.map((dormId) => {
                    const dorm = progressDormOptions.find(
                      (d) => d.dormitoryId === dormId,
                    )
                    return (
                      <Badge
                        key={dormId}
                        variant="secondary"
                        className="gap-1 pr-1"
                      >
                        <span>{dorm?.dormitoryName ?? 'Asrama'}</span>
                        <button
                          type="button"
                          onClick={() => toggleProgressDorm(dormId)}
                          aria-label={`Hapus filter ${dorm?.dormitoryName ?? 'asrama'}`}
                          className="rounded-full p-1 hover:bg-muted-foreground/20"
                        >
                          <X aria-hidden="true" size={12} />
                        </button>
                      </Badge>
                    )
                  })}
                  <Button
                    type="button"
                    size="xs"
                    variant="ghost"
                    onClick={clearProgressDorms}
                  >
                    Reset
                  </Button>
                </div>
              )}
            </div>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2
                  aria-hidden="true"
                  size={16}
                  className="animate-spin"
                />
                Menghitung progres SKS…
              </div>
            ) : progData ? (
              <>
                <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5 sm:gap-3">
                  <div className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">
                      Santri Aktif
                    </p>
                    <p className="text-lg font-semibold">
                      {progData.summary.totalStudents}
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">Aman</p>
                    <p className="text-lg font-semibold text-emerald-700 dark:text-emerald-300">
                      {progData.summary.aman} ({progData.summary.amanPercent}%)
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">Waspada</p>
                    <p className="text-lg font-semibold text-amber-700 dark:text-amber-300">
                      {progData.summary.waspada} (
                      {progData.summary.waspadaPercent}%)
                    </p>
                  </div>
                  <div className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">Telat</p>
                    <p className="text-lg font-semibold text-destructive">
                      {progData.summary.telat} ({progData.summary.telatPercent}
                      %)
                    </p>
                  </div>
                  <div className="col-span-2 rounded-lg border p-3 sm:col-span-1">
                    <p className="text-xs text-muted-foreground">
                      Rata-rata SKS Lulus
                    </p>
                    <p className="text-lg font-semibold">
                      {progData.summary.avgCompletionPercent}%
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                    <h3 className="text-sm font-semibold">
                      Rekap per Asrama
                    </h3>
                    <span className="text-xs text-muted-foreground">
                      Ketuk asrama untuk menambah/melepas filter
                    </span>
                  </div>

                  {/* Mobile cards - Rekap per Asrama */}
                  <div className="space-y-2.5 md:hidden">
                    {progData.byDormitory.length === 0 ? (
                      <p className="rounded-lg border py-6 text-center text-xs text-muted-foreground">
                        Belum ada data santri aktif pada filter asrama terpilih.
                      </p>
                    ) : (
                      progData.byDormitory.map((row) => {
                        const isSelected = selectedProgressDormIds.includes(
                          row.dormitoryId,
                        )
                        return (
                          <button
                            key={row.dormitoryId}
                            type="button"
                            onClick={() => toggleProgressDorm(row.dormitoryId)}
                            className={`w-full space-y-2 rounded-xl border p-3 text-left transition-colors ${
                              isSelected
                                ? 'border-primary/50 bg-primary/5'
                                : 'border-border/70 bg-card hover:bg-muted/30'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold">
                                  {row.dormitoryName}
                                </p>
                                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                                  <Badge
                                    variant="outline"
                                    className="text-[10px]"
                                  >
                                    {row.groupScope === 'PUTRI'
                                      ? 'Putri'
                                      : 'Putra'}
                                  </Badge>
                                  {isSelected && (
                                    <Badge
                                      variant="secondary"
                                      className="text-[10px]"
                                    >
                                      Dipilih
                                    </Badge>
                                  )}
                                </div>
                              </div>
                              <div className="text-right">
                                <p className="text-base font-bold text-primary">
                                  {row.avgCompletionPercent}%
                                </p>
                                <p className="text-[11px] text-muted-foreground">
                                  Rata-rata SKS
                                </p>
                              </div>
                            </div>
                            <div className="grid grid-cols-4 gap-1.5 rounded-lg bg-muted/30 p-2 text-center text-xs">
                              <div>
                                <p className="text-[10px] text-muted-foreground">
                                  Santri
                                </p>
                                <p className="font-semibold">
                                  {row.totalStudents}
                                </p>
                              </div>
                              <div>
                                <p className="text-[10px] text-muted-foreground">
                                  Aman
                                </p>
                                <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                                  {row.aman}
                                </p>
                              </div>
                              <div>
                                <p className="text-[10px] text-muted-foreground">
                                  Waspada
                                </p>
                                <p className="font-semibold text-amber-700 dark:text-amber-300">
                                  {row.waspada}
                                </p>
                              </div>
                              <div>
                                <p className="text-[10px] text-muted-foreground">
                                  Telat
                                </p>
                                <p className="font-semibold text-destructive">
                                  {row.telat}
                                </p>
                              </div>
                            </div>
                          </button>
                        )
                      })
                    )}
                  </div>

                  {/* Desktop table - Rekap per Asrama */}
                  <div className="hidden overflow-x-auto md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Asrama</TableHead>
                          <TableHead>Kelompok</TableHead>
                          <TableHead>Santri</TableHead>
                          <TableHead>Aman</TableHead>
                          <TableHead>Waspada</TableHead>
                          <TableHead>Telat</TableHead>
                          <TableHead>Rata-rata SKS</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {progData.byDormitory.length === 0 ? (
                          <TableRow>
                            <TableCell
                              colSpan={7}
                              className="py-6 text-center text-xs text-muted-foreground"
                            >
                              Belum ada data santri aktif pada filter asrama
                              terpilih.
                            </TableCell>
                          </TableRow>
                        ) : (
                          progData.byDormitory.map((row) => {
                            const isSelected = selectedProgressDormIds.includes(
                              row.dormitoryId,
                            )
                            return (
                              <TableRow
                                key={row.dormitoryId}
                                onClick={() =>
                                  toggleProgressDorm(row.dormitoryId)
                                }
                                className={
                                  isSelected
                                    ? 'cursor-pointer bg-primary/5 hover:bg-primary/10'
                                    : 'cursor-pointer'
                                }
                              >
                                <TableCell className="text-xs font-medium">
                                  <div className="flex items-center gap-2">
                                    <span>{row.dormitoryName}</span>
                                    {isSelected && (
                                      <Badge
                                        variant="secondary"
                                        className="text-[10px]"
                                      >
                                        Dipilih
                                      </Badge>
                                    )}
                                  </div>
                                </TableCell>
                                <TableCell className="text-xs">
                                  <Badge variant="outline">
                                    {row.groupScope === 'PUTRI'
                                      ? 'Putri'
                                      : 'Putra'}
                                  </Badge>
                                </TableCell>
                                <TableCell className="text-xs">
                                  {row.totalStudents}
                                </TableCell>
                                <TableCell className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                                  {row.aman}
                                </TableCell>
                                <TableCell className="text-xs font-medium text-amber-700 dark:text-amber-300">
                                  {row.waspada}
                                </TableCell>
                                <TableCell className="text-xs font-medium text-destructive">
                                  {row.telat}
                                </TableCell>
                                <TableCell className="text-xs font-semibold">
                                  {row.avgCompletionPercent}%
                                </TableCell>
                              </TableRow>
                            )
                          })
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex flex-col gap-0.5 sm:flex-row sm:items-center sm:justify-between">
                    <h3 className="text-sm font-semibold">
                      Rekap per Fan / Track
                    </h3>
                    <span className="text-xs text-muted-foreground">
                      {selectedProgressDormIds.length === 0
                        ? 'Cakupan: Semua Asrama'
                        : `Cakupan: ${selectedProgressDormIds.length} Asrama dipilih`}
                    </span>
                  </div>

                  {/* Mobile cards - Rekap per Fan */}
                  <div className="space-y-2.5 md:hidden">
                    {progData.byTrack.length === 0 ? (
                      <p className="rounded-lg border py-6 text-center text-xs text-muted-foreground">
                        Belum ada data progres fan pada filter asrama terpilih.
                      </p>
                    ) : (
                      progData.byTrack.map((row) => (
                        <div
                          key={row.trackId}
                          className="space-y-2 rounded-xl border border-border/70 p-3"
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <p className="truncate text-sm font-semibold">
                                {row.trackName}
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                Target {row.targetDays} hari
                              </p>
                            </div>
                            <div className="text-right">
                              <p className="text-base font-bold text-primary">
                                {row.avgCompletionPercent}%
                              </p>
                              <p className="text-[11px] text-muted-foreground">
                                Rata-rata SKS
                              </p>
                            </div>
                          </div>
                          <div className="grid grid-cols-4 gap-1.5 rounded-lg bg-muted/30 p-2 text-center text-xs">
                            <div>
                              <p className="text-[10px] text-muted-foreground">
                                Santri
                              </p>
                              <p className="font-semibold">
                                {row.totalStudents}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] text-muted-foreground">
                                Aman
                              </p>
                              <p className="font-semibold text-emerald-700 dark:text-emerald-300">
                                {row.aman}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] text-muted-foreground">
                                Waspada
                              </p>
                              <p className="font-semibold text-amber-700 dark:text-amber-300">
                                {row.waspada}
                              </p>
                            </div>
                            <div>
                              <p className="text-[10px] text-muted-foreground">
                                Telat
                              </p>
                              <p className="font-semibold text-destructive">
                                {row.telat}
                              </p>
                            </div>
                          </div>
                        </div>
                      ))
                    )}
                  </div>

                  {/* Desktop table - Rekap per Fan */}
                  <div className="hidden overflow-x-auto md:block">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Fan</TableHead>
                          <TableHead>Target Hari</TableHead>
                          <TableHead>Santri</TableHead>
                          <TableHead>Aman</TableHead>
                          <TableHead>Waspada</TableHead>
                          <TableHead>Telat</TableHead>
                          <TableHead>Rata-rata SKS</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {progData.byTrack.length === 0 ? (
                          <TableRow>
                            <TableCell
                              colSpan={7}
                              className="py-6 text-center text-xs text-muted-foreground"
                            >
                              Belum ada data progres fan pada filter asrama
                              terpilih.
                            </TableCell>
                          </TableRow>
                        ) : (
                          progData.byTrack.map((row) => (
                            <TableRow key={row.trackId}>
                              <TableCell className="text-xs font-medium">
                                {row.trackName}
                              </TableCell>
                              <TableCell className="text-xs">
                                {row.targetDays} hari
                              </TableCell>
                              <TableCell className="text-xs">
                                {row.totalStudents}
                              </TableCell>
                              <TableCell className="text-xs font-medium text-emerald-700 dark:text-emerald-300">
                                {row.aman}
                              </TableCell>
                              <TableCell className="text-xs font-medium text-amber-700 dark:text-amber-300">
                                {row.waspada}
                              </TableCell>
                              <TableCell className="text-xs font-medium text-destructive">
                                {row.telat}
                              </TableCell>
                              <TableCell className="text-xs font-semibold">
                                {row.avgCompletionPercent}%
                              </TableCell>
                            </TableRow>
                          ))
                        )}
                      </TableBody>
                    </Table>
                  </div>
                </div>
              </>
            ) : null}
          </CardContent>
        </Card>
      )}

      {hasAnyReportAccess &&
        activeTab === 'homeroom' &&
        !homeroomUnavailableNote && (
        <Card>
          <CardHeader className="flex flex-col gap-3 border-b border-border/70 sm:flex-row sm:items-start sm:justify-between">
            <div className="space-y-1">
              <CardTitle className="text-base">
                Laporan Wali Kelas &amp; Unduh Rapor Bulanan
              </CardTitle>
              <CardDescription>
                Unduh rapor PDF per santri atau arsip ZIP satu kelas (seluruh
                unduhan terproteksi sesi, cakupan, dan audit).
              </CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {homeData?.selectedClassId && (
                <a
                  href={homeroomZipUrl(
                    homeData.selectedClassId,
                    homeData.month,
                  )}
                  download
                  className={buttonVariants({ size: 'sm' })}
                >
                  <FileArchive aria-hidden="true" size={14} />
                  Unduh ZIP Kelas
                </a>
              )}
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={loading}
                onClick={triggerReload}
              >
                <RefreshCw
                  aria-hidden="true"
                  size={14}
                  className={loading ? 'animate-spin' : undefined}
                />
                Muat Ulang
              </Button>
            </div>
          </CardHeader>
          <CardContent className="space-y-4 pt-4">
            <div className="grid gap-3 rounded-xl border border-border/70 bg-muted/15 p-3 sm:grid-cols-3">
              <div className="space-y-1">
                <Label htmlFor="rep-home-month" className="text-xs">
                  Bulan Rapor (YYYY-MM)
                </Label>
                <Input
                  id="rep-home-month"
                  type="month"
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                />
              </div>
              <div className="space-y-1">
                <Label htmlFor="rep-home-class" className="text-xs">
                  Kelas
                </Label>
                <Select
                  value={selectedClassId || '__none__'}
                  onValueChange={(v) =>
                    setSelectedClassId(!v || v === '__none__' ? '' : v)
                  }
                >
                  <SelectTrigger id="rep-home-class" className="w-full">
                    <SelectValue placeholder="Pilih kelas">
                      {(() => {
                        const cls = homeData?.classes.find(
                          (c) => c.classId === selectedClassId,
                        )
                        return cls
                          ? `${cls.className} — ${cls.dormitoryName} (${cls.studentCount})`
                          : 'Pilih kelas'
                      })()}
                    </SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    {homeData?.classes.map((c) => (
                      <SelectItem key={c.classId} value={c.classId}>
                        {c.className} — {c.dormitoryName} ({c.studentCount})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="flex items-end">
                <Button
                  type="button"
                  size="sm"
                  disabled={loading}
                  onClick={triggerReload}
                  className="w-full sm:w-auto"
                >
                  Tampilkan Kelas
                </Button>
              </div>
            </div>

            {loading ? (
              <div className="flex items-center justify-center gap-2 py-8 text-sm text-muted-foreground">
                <Loader2
                  aria-hidden="true"
                  size={16}
                  className="animate-spin"
                />
                Memuat laporan wali kelas…
              </div>
            ) : homeData ? (
              <>
                {/* Mobile cards - Wali Kelas */}
                <div className="space-y-2.5 md:hidden">
                  {homeData.students.length === 0 ? (
                    <p className="rounded-lg border py-6 text-center text-xs text-muted-foreground">
                      Belum ada santri pada kelas dan bulan terpilih.
                    </p>
                  ) : (
                    homeData.students.map((st) => (
                      <div
                        key={st.studentId}
                        className="space-y-2.5 rounded-xl border border-border/70 p-3"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold">
                              {st.studentName}
                            </p>
                            <p className="font-mono text-[11px] text-muted-foreground">
                              NIS {st.studentNis}
                            </p>
                          </div>
                          {targetBadge(st.targetStatus)}
                        </div>
                        <div className="grid grid-cols-2 gap-2 rounded-lg bg-muted/30 p-2 text-xs">
                          <div>
                            <p className="text-[10px] text-muted-foreground">
                              Kehadiran (H/S/I/A)
                            </p>
                            <p className="font-medium">
                              {st.present}/{st.sick}/{st.permit}/{st.absent} (
                              <strong>{st.attendancePercent}%</strong>)
                            </p>
                          </div>
                          <div>
                            <p className="text-[10px] text-muted-foreground">
                              Progres SKS
                            </p>
                            <p className="font-medium">
                              {st.passedSks} / {st.totalTrackSks} (
                              <strong>{st.completionPercent}%</strong>)
                            </p>
                          </div>
                        </div>
                        <a
                          href={studentMonthlyPdfUrl(
                            st.studentId,
                            homeData.month,
                            homeData.selectedClassId,
                          )}
                          download
                          className={`${buttonVariants({
                            size: 'sm',
                            variant: 'outline',
                          })} w-full`}
                        >
                          <FileText aria-hidden="true" size={14} />
                          <Download aria-hidden="true" size={13} />
                          Unduh Rapor PDF
                        </a>
                      </div>
                    ))
                  )}
                </div>

                {/* Desktop table - Wali Kelas */}
                <div className="hidden overflow-x-auto md:block">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Santri</TableHead>
                        <TableHead>Kehadiran (H/S/I/A)</TableHead>
                        <TableHead>Progres SKS</TableHead>
                        <TableHead>Status Target</TableHead>
                        <TableHead className="text-right">Rapor PDF</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {homeData.students.map((st) => (
                        <TableRow key={st.studentId}>
                          <TableCell className="text-xs">
                            <p className="font-semibold">{st.studentName}</p>
                            <p className="font-mono text-[11px] text-muted-foreground">
                              NIS {st.studentNis}
                            </p>
                          </TableCell>
                          <TableCell className="text-xs">
                            {st.present}/{st.sick}/{st.permit}/{st.absent} (
                            <strong>{st.attendancePercent}%</strong>)
                          </TableCell>
                          <TableCell className="text-xs">
                            {st.passedSks} / {st.totalTrackSks} (
                            {st.completionPercent}%)
                          </TableCell>
                          <TableCell>{targetBadge(st.targetStatus)}</TableCell>
                          <TableCell className="text-right">
                            <a
                              href={studentMonthlyPdfUrl(
                                st.studentId,
                                homeData.month,
                                homeData.selectedClassId,
                              )}
                              download
                              className={buttonVariants({
                                size: 'xs',
                                variant: 'outline',
                              })}
                            >
                              <FileText aria-hidden="true" size={12} />
                              <Download aria-hidden="true" size={11} />
                              PDF
                            </a>
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
