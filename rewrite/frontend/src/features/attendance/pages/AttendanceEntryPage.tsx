import {
  AlertCircle,
  CalendarDays,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Info,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import {
  fetchSchedulesList,
  formatDayOfWeek,
  SCHEDULE_VIEW_PERMISSIONS,
  type ScheduleItem,
} from '@/features/teaching'
import { ApiClientError } from '@/lib/api-client'
import type { AttendanceScheduleContext } from '../components/AttendanceTakePanel'
import {
  formatJakartaDateLong,
  getTodayJakartaDate,
  getTodayJakartaDayOfWeek,
  isScheduleEffectiveOnJakartaDate,
  UUID_REGEX,
} from '../schemas/attendance-schemas'

type SchedulesLoadStatus = 'idle' | 'loading' | 'ready' | 'forbidden' | 'error'

interface SchedulesLoadSnapshot {
  status: SchedulesLoadStatus
  items: ScheduleItem[]
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
}

async function resolveTodayActiveSchedules(
  dayOfWeek: number,
  signal: AbortSignal,
): Promise<SchedulesLoadSnapshot | 'unauthenticated' | null> {
  try {
    const first = await fetchSchedulesList(
      { active: true, dayOfWeek, page: 1, limit: 100 },
      signal,
    )
    if (signal.aborted) return null
    const all = [...first.items]
    if (first.pagination.totalPages > 1) {
      const restPages = Array.from(
        { length: first.pagination.totalPages - 1 },
        (_, idx) => idx + 2,
      )
      const restResults = await Promise.all(
        restPages.map((p) =>
          fetchSchedulesList(
            { active: true, dayOfWeek, page: p, limit: 100 },
            signal,
          ),
        ),
      )
      if (signal.aborted) return null
      for (const next of restResults) {
        all.push(...next.items)
      }
    }
    return {
      status: 'ready',
      items: all,
      requestId: first.requestId || null,
      errorCode: null,
      errorMessage: null,
    }
  } catch (error) {
    if (
      signal.aborted ||
      (error instanceof DOMException && error.name === 'AbortError')
    ) {
      return null
    }
    if (error instanceof ApiClientError) {
      if (error.status === 401) return 'unauthenticated'
      if (error.status === 403) {
        return {
          status: 'forbidden',
          items: [],
          requestId: error.requestId,
          errorCode: error.code,
          errorMessage: error.message,
        }
      }
      return {
        status: 'error',
        items: [],
        requestId: error.requestId,
        errorCode: error.code,
        errorMessage: error.message,
      }
    }
    return {
      status: 'error',
      items: [],
      requestId: null,
      errorCode: 'SERVICE_UNAVAILABLE',
      errorMessage: 'Gagal memuat jadwal aktif pengajar.',
    }
  }
}

function toScheduleContext(item: ScheduleItem): AttendanceScheduleContext {
  return {
    classId: item.classId,
    className: item.className,
    dormitoryId: item.dormitoryId,
    dormitoryName: item.dormitoryName,
    subjectName: item.subjectName,
    teacherName: item.teacherName,
    slotNumber: item.slotNumber,
    startTime: item.startTime,
    endTime: item.endTime,
  }
}

export function AttendanceEntryPage() {
  const navigate = useNavigate()
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const todayDate = useMemo(() => getTodayJakartaDate(), [])
  const todayDayOfWeek = useMemo(() => getTodayJakartaDayOfWeek(), [])

  const canViewAttendance =
    access.status === 'error' ||
    (access.status === 'ready' && access.hasPermission('attendance', 'view'))
  const canViewSchedules =
    access.status === 'error' ||
    (access.status === 'ready' &&
      access.hasAnyPermission(SCHEDULE_VIEW_PERMISSIONS))
  const canCorrect =
    access.status === 'ready' && access.hasPermission('attendance', 'correct')
  const canMonitor =
    access.status === 'ready' && access.hasPermission('attendance', 'monitor')

  const shouldLoadSchedules = canViewAttendance && canViewSchedules
  const [snapshot, setSnapshot] = useState<SchedulesLoadSnapshot>(() => ({
    status: shouldLoadSchedules ? 'loading' : 'idle',
    items: [],
    requestId: null,
    errorCode: null,
    errorMessage: null,
  }))
  const [prevLoadFlag, setPrevLoadFlag] = useState(shouldLoadSchedules)
  if (prevLoadFlag !== shouldLoadSchedules) {
    setPrevLoadFlag(shouldLoadSchedules)
    setSnapshot({
      status: shouldLoadSchedules ? 'loading' : 'idle',
      items: [],
      requestId: null,
      errorCode: null,
      errorMessage: null,
    })
  }

  const [manualScheduleId, setManualScheduleId] = useState('')
  const [manualError, setManualError] = useState<string | null>(null)

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  const reloadSchedules = useCallback(async () => {
    controllerRef.current?.abort()
    if (!mountedRef.current || !shouldLoadSchedules) return
    const controller = new AbortController()
    controllerRef.current = controller
    setSnapshot({
      status: 'loading',
      items: [],
      requestId: null,
      errorCode: null,
      errorMessage: null,
    })
    const next = await resolveTodayActiveSchedules(
      getTodayJakartaDayOfWeek(),
      controller.signal,
    )
    if (!mountedRef.current || controllerRef.current !== controller) return
    if (next === 'unauthenticated') {
      void refreshSession()
      return
    }
    if (next) setSnapshot(next)
  }, [shouldLoadSchedules, refreshSession])

  useEffect(() => {
    mountedRef.current = true
    if (!shouldLoadSchedules) {
      controllerRef.current?.abort()
      controllerRef.current = null
      return () => {
        mountedRef.current = false
      }
    }
    const controller = new AbortController()
    controllerRef.current = controller
    void resolveTodayActiveSchedules(todayDayOfWeek, controller.signal).then(
      (next) => {
        if (!mountedRef.current || controllerRef.current !== controller) return
        if (next === 'unauthenticated') {
          void refreshSession()
          return
        }
        if (next) setSnapshot(next)
      },
    )
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
      controllerRef.current = null
    }
  }, [shouldLoadSchedules, todayDayOfWeek, refreshSession])

  const todaySchedules = useMemo(
    () =>
      snapshot.items
        .filter(
          (item) =>
            item.dayOfWeek === todayDayOfWeek &&
            isScheduleEffectiveOnJakartaDate(item, todayDate),
        )
        .sort((a, b) => a.slotNumber - b.slotNumber),
    [snapshot.items, todayDayOfWeek, todayDate],
  )

  const handleManualOpen = () => {
    const trimmed = manualScheduleId.trim()
    if (!UUID_REGEX.test(trimmed)) {
      setManualError('Masukkan UUID jadwal yang valid.')
      return
    }
    setManualError(null)
    void navigate(`/attendance/take/${encodeURIComponent(trimmed)}`)
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            ABSENSI HARIAN (WIB)
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Pengisian Absensi Hari Ini
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            {formatJakartaDateLong(todayDate)} ({todayDate}) · Hari{' '}
            {formatDayOfWeek(todayDayOfWeek)} ({todayDayOfWeek}) — Waktu Jakarta
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canViewSchedules && (
            <Link
              to="/teaching/schedules"
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              <CalendarDays aria-hidden="true" size={14} />
              Semua Jadwal
            </Link>
          )}
          {canMonitor && (
            <Link
              to="/attendance/monitor"
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              Monitoring Absensi
            </Link>
          )}
          {canCorrect && (
            <Link
              to="/attendance/corrections"
              className={buttonVariants({ size: 'sm', variant: 'outline' })}
            >
              Koreksi Absensi
            </Link>
          )}
        </div>
      </div>

      {access.status === 'ready' && !canViewAttendance ? (
        <Alert
          variant="destructive"
          className="border-destructive/30 bg-destructive/5"
        >
          <ShieldAlert aria-hidden="true" />
          <AlertTitle>Akses Pengisian Absensi Ditolak</AlertTitle>
          <AlertDescription>
            Halaman ini memerlukan izin <code>attendance:view</code> (dan{' '}
            <code>attendance:create</code> untuk menyimpan) bagi pengajar utama
            atau pengajar pengganti aktif.
          </AlertDescription>
        </Alert>
      ) : (
        <>
          <Alert className="border-sky-500/30 bg-sky-500/5 text-foreground">
            <Info aria-hidden="true" className="text-sky-600" />
            <AlertTitle>Aturan Pengisian Absensi Hari Ini</AlertTitle>
            <AlertDescription>
              Pengisian absensi baru hanya berlaku untuk{' '}
              <strong>hari ini menurut waktu Jakarta ({todayDate})</strong>.
              Pengajar utama maupun pengajar pengganti tetap dapat membuka
              jadwal; satu pengisi pertama yang berhasil menyimpan akan menutup
              sesi tersebut.
            </AlertDescription>
          </Alert>

          {canViewSchedules ? (
            <Card>
              <CardHeader className="border-b border-border/70">
                <div className="min-w-0">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <ClipboardCheck
                      aria-hidden="true"
                      size={16}
                      className="text-primary"
                    />
                    Jadwal Aktif Hari Ini ({formatDayOfWeek(todayDayOfWeek)})
                  </CardTitle>
                  <CardDescription>
                    {snapshot.status === 'ready'
                      ? `${todaySchedules.length} jadwal berlaku hari ini (${formatDayOfWeek(todayDayOfWeek)})`
                      : 'Memuat daftar jadwal aktif pengajar…'}
                  </CardDescription>
                </div>
                <CardAction>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={snapshot.status === 'loading'}
                    onClick={() => void reloadSchedules()}
                  >
                    <RefreshCw
                      aria-hidden="true"
                      size={14}
                      className={
                        snapshot.status === 'loading'
                          ? 'animate-spin'
                          : undefined
                      }
                    />
                    Muat Ulang
                  </Button>
                </CardAction>
              </CardHeader>

              <CardContent className="space-y-3 pt-4">
                {snapshot.status === 'loading' ? (
                  <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
                    <Loader2
                      aria-hidden="true"
                      size={16}
                      className="animate-spin"
                    />
                    Memuat jadwal hari ini…
                  </div>
                ) : snapshot.status === 'forbidden' ? (
                  <Alert
                    variant="destructive"
                    className="border-destructive/30 bg-destructive/5"
                  >
                    <ShieldAlert aria-hidden="true" />
                    <AlertTitle>
                      Akses Daftar Jadwal Ditolak
                      {snapshot.errorCode ? ` (${snapshot.errorCode})` : ''}
                    </AlertTitle>
                    <AlertDescription>
                      <p>
                        {snapshot.errorMessage ??
                          'Akun Anda tidak memiliki izin melihat daftar jadwal.'}
                      </p>
                      {snapshot.requestId && (
                        <p className="mt-1 font-mono text-xs opacity-90">
                          ID permintaan: {snapshot.requestId}
                        </p>
                      )}
                    </AlertDescription>
                  </Alert>
                ) : snapshot.status === 'error' ? (
                  <Alert
                    variant="destructive"
                    className="border-destructive/30 bg-destructive/5"
                  >
                    <AlertCircle aria-hidden="true" />
                    <AlertTitle>
                      Gagal Memuat Jadwal
                      {snapshot.errorCode ? ` (${snapshot.errorCode})` : ''}
                    </AlertTitle>
                    <AlertDescription className="space-y-2">
                      <p>
                        {snapshot.errorMessage ??
                          'Terjadi gangguan saat memuat jadwal aktif.'}
                      </p>
                      {snapshot.requestId && (
                        <p className="font-mono text-xs opacity-90">
                          ID permintaan: {snapshot.requestId}
                        </p>
                      )}
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => void reloadSchedules()}
                      >
                        Coba Lagi
                      </Button>
                    </AlertDescription>
                  </Alert>
                ) : todaySchedules.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center">
                    <p className="text-sm font-medium text-foreground">
                      Tidak ada jadwal aktif pada hari{' '}
                      {formatDayOfWeek(todayDayOfWeek)}
                    </p>
                    <p className="mt-1 text-xs text-muted-foreground">
                      Tidak ada jadwal aktif yang berlaku untuk hari ini dalam
                      cakupan Anda. Buka menu Jadwal Pelajaran untuk melihat
                      jadwal di hari lain.
                    </p>
                  </div>
                ) : (
                  <ul className="space-y-2.5">
                    {todaySchedules.map((item) => (
                      <li
                        key={item.id}
                        className="flex flex-col justify-between gap-3 rounded-xl border border-border/80 bg-card p-4 sm:flex-row sm:items-center"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <Badge
                              variant="outline"
                              className="font-mono text-[11px]"
                            >
                              <Clock
                                aria-hidden="true"
                                size={11}
                                className="mr-1"
                              />
                              Slot #{item.slotNumber} · {item.startTime} –{' '}
                              {item.endTime} WIB
                            </Badge>
                            <Badge variant="outline">{item.groupScope}</Badge>
                            {item.todayAttendanceSubmitted === true && (
                              <Badge
                                variant="outline"
                                className="border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200"
                              >
                                Sudah Diisi
                              </Badge>
                            )}
                            {item.todayAttendanceSubmitted === false && (
                              <Badge
                                variant="outline"
                                className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                              >
                                Belum Diisi
                              </Badge>
                            )}
                          </div>
                          <p className="text-sm font-semibold text-foreground">
                            {item.subjectName} — {item.className}
                          </p>
                          <p className="text-xs text-muted-foreground">
                            {item.dormitoryName} · Pengajar: {item.teacherName}
                          </p>
                        </div>

                        <Link
                          to={`/attendance/take/${item.id}`}
                          state={{ scheduleContext: toScheduleContext(item) }}
                          className={buttonVariants({
                            size: 'sm',
                            variant: item.todayAttendanceSubmitted
                              ? 'outline'
                              : 'default',
                          })}
                        >
                          {item.todayAttendanceSubmitted
                            ? 'Lihat Absensi'
                            : 'Buka Absensi'}
                          <ChevronRight aria-hidden="true" size={14} />
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Buka Pratinjau Absensi dengan ID Jadwal
                </CardTitle>
                <CardDescription>
                  Akun Anda memiliki <code>attendance:view</code> tanpa izin
                  membaca daftar jadwal (<code>teacher.schedule:view</code> /{' '}
                  <code>dormitory.schedule:view</code>). Masukkan ID jadwal hari
                  ini secara langsung untuk membuka pratinjau.
                </CardDescription>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                  <div className="flex-1 space-y-1.5">
                    <Label htmlFor="manual-schedule-id">
                      UUID Jadwal Hari Ini
                    </Label>
                    <Input
                      id="manual-schedule-id"
                      type="text"
                      value={manualScheduleId}
                      onChange={(e) => {
                        setManualScheduleId(e.target.value)
                        setManualError(null)
                      }}
                      placeholder="00000000-0000-4000-8000-000000000000"
                    />
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    onClick={handleManualOpen}
                  >
                    Buka Pratinjau
                  </Button>
                </div>
                {manualError && (
                  <p className="text-xs font-medium text-destructive">
                    {manualError}
                  </p>
                )}
              </CardContent>
            </Card>
          )}
        </>
      )}
    </div>
  )
}
