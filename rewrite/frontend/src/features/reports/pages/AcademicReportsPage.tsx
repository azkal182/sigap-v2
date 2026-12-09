import {
  AlertCircle,
  BarChart3,
  Download,
  FileArchive,
  FileText,
  Loader2,
  RefreshCw,
  Target,
  Users,
} from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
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

  const [tab, setTab] = useState<ReportTab>('attendance')

  const [dateFrom, setDateFrom] = useState('')
  const [dateTo, setDateTo] = useState('')
  const [month, setMonth] = useState('')
  const [selectedClassId, setSelectedClassId] = useState('')

  const [reloadTick, setReloadTick] = useState(0)
  const [appliedDateFrom, setAppliedDateFrom] = useState('')
  const [appliedDateTo, setAppliedDateTo] = useState('')
  const [appliedMonth, setAppliedMonth] = useState('')
  const [appliedClassId, setAppliedClassId] = useState('')

  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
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
    const controller = new AbortController()
    let active = true
    const run = async () => {
      try {
        if (tab === 'attendance') {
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
        } else if (tab === 'progress') {
          const res = await fetchAcademicProgressReport({}, controller.signal)
          if (!active) return
          setProgData(res.data)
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
        if (active) setError(null)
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
    tab,
    appliedDateFrom,
    appliedDateTo,
    appliedMonth,
    appliedClassId,
    reloadTick,
    refreshSession,
  ])

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            LAPORAN AKADEMIK (V6a)
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Dashboard &amp; Laporan Akademik
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Rekap kehadiran (operasional + legacy), status target &amp; progres
            SKS, laporan wali kelas, serta unduhan rapor PDF dan arsip ZIP.
          </p>
        </div>

        <div className="flex flex-wrap gap-2" role="tablist">
          <Button
            type="button"
            role="tab"
            aria-selected={tab === 'attendance'}
            size="sm"
            variant={tab === 'attendance' ? 'default' : 'outline'}
            onClick={() => {
              setLoading(true)
              setTab('attendance')
            }}
          >
            <BarChart3 aria-hidden="true" size={14} />
            Kehadiran
          </Button>
          <Button
            type="button"
            role="tab"
            aria-selected={tab === 'progress'}
            size="sm"
            variant={tab === 'progress' ? 'default' : 'outline'}
            onClick={() => {
              setLoading(true)
              setTab('progress')
            }}
          >
            <Target aria-hidden="true" size={14} />
            Target &amp; SKS
          </Button>
          <Button
            type="button"
            role="tab"
            aria-selected={tab === 'homeroom'}
            size="sm"
            variant={tab === 'homeroom' ? 'default' : 'outline'}
            onClick={() => {
              setLoading(true)
              setTab('homeroom')
            }}
          >
            <Users aria-hidden="true" size={14} />
            Wali Kelas &amp; Rapor
          </Button>
        </div>
      </div>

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

      {tab === 'attendance' && (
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
                <div className="grid gap-3 sm:grid-cols-5">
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
                  <div className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">Alpa</p>
                    <p className="text-lg font-semibold text-destructive">
                      {attData.summary.absent}
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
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

      {tab === 'progress' && (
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
                <div className="grid gap-3 sm:grid-cols-5">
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
                  <div className="rounded-lg border p-3">
                    <p className="text-xs text-muted-foreground">
                      Rata-rata SKS Lulus
                    </p>
                    <p className="text-lg font-semibold">
                      {progData.summary.avgCompletionPercent}%
                    </p>
                  </div>
                </div>

                <div className="overflow-x-auto">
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
                      {progData.byTrack.map((row) => (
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
                          <TableCell className="text-xs">{row.aman}</TableCell>
                          <TableCell className="text-xs">
                            {row.waspada}
                          </TableCell>
                          <TableCell className="text-xs">{row.telat}</TableCell>
                          <TableCell className="text-xs font-semibold">
                            {row.avgCompletionPercent}%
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

      {tab === 'homeroom' && (
        <Card>
          <CardHeader className="border-b border-border/70">
            <div>
              <CardTitle className="text-base">
                Laporan Wali Kelas &amp; Unduh Rapor Bulanan
              </CardTitle>
              <CardDescription>
                Unduh rapor PDF per santri atau arsip ZIP satu kelas (seluruh
                unduhan terproteksi sesi, cakupan, dan audit).
              </CardDescription>
            </div>
            <CardAction className="flex items-center gap-2">
              {homeData?.selectedClassId && (
                <Button
                  size="sm"
                  nativeButton={false}
                  render={
                    <a
                      href={homeroomZipUrl(
                        homeData.selectedClassId,
                        homeData.month,
                      )}
                      download
                    />
                  }
                >
                  <FileArchive aria-hidden="true" size={14} />
                  Unduh ZIP Kelas
                </Button>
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
            </CardAction>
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
                    <SelectValue placeholder="Pilih kelas" />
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
              <div className="overflow-x-auto">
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
                          <Button
                            size="xs"
                            variant="outline"
                            nativeButton={false}
                            render={
                              <a
                                href={studentMonthlyPdfUrl(
                                  st.studentId,
                                  homeData.month,
                                )}
                                download
                              />
                            }
                          >
                            <FileText aria-hidden="true" size={12} />
                            <Download aria-hidden="true" size={11} />
                            PDF
                          </Button>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : null}
          </CardContent>
        </Card>
      )}
    </div>
  )
}
