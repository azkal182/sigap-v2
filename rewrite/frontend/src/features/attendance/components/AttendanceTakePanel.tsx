import {
  AlertCircle,
  AlertTriangle,
  CheckCheck,
  CheckCircle2,
  ClipboardCheck,
  Info,
  Loader2,
  RefreshCw,
  Send,
  ShieldAlert,
  Users,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiClientError } from '@/lib/api-client'
import {
  submitAttendance,
  type AttendancePreviewData,
  type AttendanceStatus,
  type SubmitAttendanceRecordInput,
} from '../api/attendance'
import type { AttendancePreviewStatus } from '../hooks/use-attendance-preview'
import {
  ATTENDANCE_STATUS_LABELS,
  ATTENDANCE_STATUS_OPTIONS,
  byteLength,
  computeAttendancePayloadFingerprint,
  formatJakartaDateLong,
  generateUuidV4,
  isUncertainMutationError,
  MAX_ATTENDANCE_NOTE_BYTES,
  MAX_ATTENDANCE_ROSTER,
} from '../schemas/attendance-schemas'
import {
  AttendanceFeedbackAlert,
  type AttendanceMutationFeedback,
} from './AttendanceFeedbackAlert'
import { AttendanceStatusBadge } from './AttendanceStatusBadge'

export interface AttendanceScheduleContext {
  classId?: string
  className?: string
  dormitoryId?: string
  dormitoryName?: string
  subjectName?: string
  teacherName?: string
  slotNumber?: number
  startTime?: string
  endTime?: string
}

export interface AttendanceTakePanelProps {
  scheduleId: string
  date: string
  scheduleContext?: AttendanceScheduleContext | null
  status: AttendancePreviewStatus
  isReloading?: boolean
  data: AttendancePreviewData | null
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  canCreateAttendance: boolean
  canCorrectAttendance: boolean
  canViewStudents: boolean
  onReload: () => Promise<void>
  onUnauthenticated: () => void
}

interface DraftRowState {
  status: AttendanceStatus | null
  note: string
}

interface DraftRowOverride {
  status?: AttendanceStatus
  note?: string
}

export function AttendanceTakePanel({
  scheduleId,
  date,
  scheduleContext,
  status,
  isReloading = false,
  data,
  requestId,
  errorCode,
  errorMessage,
  canCreateAttendance,
  canCorrectAttendance,
  canViewStudents,
  onReload,
  onUnauthenticated,
}: AttendanceTakePanelProps) {
  const contextKey = `${scheduleId}::${date}`
  const isAlreadySubmitted = Boolean(data?.alreadySubmitted)
  const [prevContextKey, setPrevContextKey] = useState(contextKey)
  const [prevAlreadySubmitted, setPrevAlreadySubmitted] =
    useState(isAlreadySubmitted)
  const [overrides, setOverrides] = useState<Record<string, DraftRowOverride>>(
    {},
  )
  const [validationError, setValidationError] = useState<string | null>(null)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<AttendanceMutationFeedback | null>(
    null,
  )
  const [uncertainOutcome, setUncertainOutcome] = useState(false)

  if (prevContextKey !== contextKey) {
    setPrevContextKey(contextKey)
    setPrevAlreadySubmitted(isAlreadySubmitted)
    setOverrides({})
    setValidationError(null)
    setFeedback(null)
    setUncertainOutcome(false)
  } else if (prevAlreadySubmitted !== isAlreadySubmitted) {
    setPrevAlreadySubmitted(isAlreadySubmitted)
    if (isAlreadySubmitted) {
      setOverrides({})
      setValidationError(null)
      setUncertainOutcome(false)
    }
  }

  // Idempotency key is bound strictly to an exact payload fingerprint.
  // Retrying an identical payload reuses the same key; any change generates a fresh UUID.
  const idempotencyRef = useRef<{ fingerprint: string; key: string } | null>(
    null,
  )
  const submitControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    idempotencyRef.current = null
  }, [contextKey, isAlreadySubmitted])

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      submitControllerRef.current?.abort()
    }
  }, [])

  const records = useMemo(() => data?.records ?? [], [data])

  const draft = useMemo(() => {
    if (!data || data.alreadySubmitted) {
      return {} as Record<string, DraftRowState>
    }
    const map: Record<string, DraftRowState> = {}
    for (const rec of data.records) {
      const override = overrides[rec.studentId]
      map[rec.studentId] = {
        status:
          override?.status !== undefined
            ? override.status
            : rec.permitConflict
              ? null
              : rec.status,
        note: override?.note ?? '',
      }
    }
    return map
  }, [data, overrides])

  const summary = useMemo(() => {
    let selected = 0
    let unselected = 0
    let conflicts = 0
    let legacyDefaults = 0
    for (const rec of records) {
      const current = draft[rec.studentId]?.status ?? null
      if (current) selected += 1
      else unselected += 1
      if (rec.permitConflict) conflicts += 1
      if (
        (rec.defaultSource === 'LEGACY_PERMIT' ||
          rec.defaultSource === 'SECURITY_GATE' ||
          rec.defaultSource === 'HEALTH_VISIT') &&
        !rec.permitConflict
      ) {
        legacyDefaults += 1
      }
    }
    return {
      total: records.length,
      selected,
      unselected,
      conflicts,
      legacyDefaults,
    }
  }, [records, draft])

  const rosterExceedsLimit = records.length > MAX_ATTENDANCE_ROSTER

  const effectiveContext: AttendanceScheduleContext | undefined =
    scheduleContext ?? data?.schedule

  const updateRowStatus = (studentId: string, nextStatus: AttendanceStatus) => {
    setValidationError(null)
    setUncertainOutcome(false)
    setOverrides((prev) => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        status: nextStatus,
      },
    }))
  }

  const markRemainingPresent = () => {
    if (!canCreateAttendance || isSubmitting) return
    setValidationError(null)
    setUncertainOutcome(false)
    setOverrides((prev) => {
      const next = { ...prev }
      for (const rec of records) {
        const currentStatus =
          next[rec.studentId]?.status !== undefined
            ? next[rec.studentId]?.status
            : rec.status
        if (currentStatus === null || currentStatus === undefined) {
          next[rec.studentId] = {
            ...next[rec.studentId],
            status: 'PRESENT',
          }
        }
      }
      return next
    })
    toast.success('Sisa santri ditandai Hadir', {
      description: 'Pilihan izin atau status yang sudah dipilih tetap terjaga.',
    })
  }

  const updateRowNote = (studentId: string, nextNote: string) => {
    setValidationError(null)
    setUncertainOutcome(false)
    setOverrides((prev) => ({
      ...prev,
      [studentId]: {
        ...prev[studentId],
        note: nextNote,
      },
    }))
  }

  const handleSubmit = async () => {
    if (!data || data.alreadySubmitted || isSubmitting || !canCreateAttendance) {
      return
    }
    if (records.length === 0) {
      setValidationError('Daftar santri kosong; tidak ada absensi yang disimpan.')
      return
    }
    if (rosterExceedsLimit) {
      setValidationError(
        `Jumlah santri (${records.length}) melebihi batas maksimal ${MAX_ATTENDANCE_ROSTER} santri per pengiriman.`,
      )
      return
    }

    const missingNames: string[] = []
    const payloadRecords: SubmitAttendanceRecordInput[] = []

    for (const rec of records) {
      const entry = draft[rec.studentId]
      const chosenStatus = entry?.status ?? null
      if (!chosenStatus) {
        missingNames.push(rec.name)
        continue
      }
      const trimmedNote = entry?.note.trim() ?? ''
      if (
        trimmedNote.length > 0 &&
        byteLength(trimmedNote) > MAX_ATTENDANCE_NOTE_BYTES
      ) {
        setValidationError(
          `Catatan untuk ${rec.name} melebihi batas maksimal ${MAX_ATTENDANCE_NOTE_BYTES} byte.`,
        )
        return
      }
      payloadRecords.push({
        studentId: rec.studentId,
        status: chosenStatus,
        note: trimmedNote.length > 0 ? trimmedNote : null,
      })
    }

    if (missingNames.length > 0) {
      setValidationError(
        `Status absensi wajib dipilih untuk seluruh santri. Masih ada ${missingNames.length} santri belum dipilih (${missingNames.slice(0, 3).join(', ')}${missingNames.length > 3 ? ', …' : ''}).`,
      )
      return
    }

    const fingerprint = computeAttendancePayloadFingerprint(
      scheduleId,
      date,
      payloadRecords,
    )
    const idempotencyKey =
      idempotencyRef.current &&
      idempotencyRef.current.fingerprint === fingerprint
        ? idempotencyRef.current.key
        : generateUuidV4()
    idempotencyRef.current = { fingerprint, key: idempotencyKey }

    submitControllerRef.current?.abort()
    const controller = new AbortController()
    submitControllerRef.current = controller
    setIsSubmitting(true)
    setValidationError(null)
    setFeedback(null)
    setUncertainOutcome(false)

    try {
      const response = await submitAttendance(
        {
          scheduleId,
          date,
          idempotencyKey,
          records: payloadRecords,
        },
        controller.signal,
      )
      if (!mountedRef.current || submitControllerRef.current !== controller) {
        return
      }
      idempotencyRef.current = null
      setFeedback({
        kind: 'success',
        title: 'Absensi Berhasil Disimpan',
        message: `Absensi ${payloadRecords.length} santri untuk tanggal ${date} (WIB) tersimpan dengan ID sesi ${response.data.id}.`,
        requestId: response.meta.requestId || null,
      })
      await onReload()
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) return
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        if (error.status === 409) {
          idempotencyRef.current = null
          setFeedback({
            kind: 'warning',
            title: 'Absensi Tidak Disimpan — Keadaan Berubah',
            message: `${error.message} Kemungkinan absensi sudah diisi pengajar utama/pengganti lain atau roster kelas berubah. Memuat ulang status terbaru dari server.`,
            code: error.code,
            requestId: error.requestId,
          })
          await onReload()
          return
        }
        if (isUncertainMutationError(error.status, error.code)) {
          // Keep idempotencyRef so retrying the IDENTICAL payload reuses the same key safely
          setUncertainOutcome(true)
          setFeedback({
            kind: 'warning',
            title: 'Status Penyimpanan Absensi Belum Dapat Dipastikan',
            message: `${error.message} Periksa status terbaru dari server sebelum mencoba lagi. Jika belum tersimpan dan Anda mengirim ulang data yang identik, kunci idempotensi yang sama akan digunakan secara aman.`,
            code: error.code,
            requestId: error.requestId,
          })
          return
        }
        idempotencyRef.current = null
        setFeedback({
          kind: 'error',
          title: 'Gagal Menyimpan Absensi',
          message: error.message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setUncertainOutcome(true)
        setFeedback({
          kind: 'warning',
          title: 'Status Penyimpanan Absensi Belum Dapat Dipastikan',
          message:
            'Koneksi terputus saat menyimpan absensi. Periksa status terbaru sebelum mencoba mengirim ulang.',
          code: 'NETWORK_ERROR',
        })
      }
    } finally {
      if (submitControllerRef.current === controller) {
        submitControllerRef.current = null
      }
      if (mountedRef.current) setIsSubmitting(false)
    }
  }

  const correctionLink = useMemo(() => {
    const params = new URLSearchParams()
    if (scheduleContext?.dormitoryId) {
      params.set('dormitoryId', scheduleContext.dormitoryId)
    }
    if (scheduleContext?.classId) {
      params.set('classId', scheduleContext.classId)
    }
    params.set('date', date)
    return `/attendance/corrections?${params.toString()}`
  }, [scheduleContext, date])

  return (
    <div className="space-y-4">
      <AttendanceFeedbackAlert feedback={feedback} />

      {uncertainOutcome && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-950 dark:text-amber-100">
          <span>
            Periksa status absensi terbaru sebelum mengirim ulang agar tidak
            terjadi kebingungan pengisian.
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={isSubmitting || status === 'loading' || isReloading}
            onClick={() => void onReload()}
          >
            <RefreshCw
              aria-hidden="true"
              size={12}
              className={isReloading ? 'animate-spin' : undefined}
            />
            Periksa Status Terbaru
          </Button>
        </div>
      )}

      <Card>
        <CardHeader className="border-b border-border/70">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <ClipboardCheck
                aria-hidden="true"
                size={16}
                className="text-primary"
              />
              {effectiveContext?.subjectName
                ? `${effectiveContext.subjectName} — ${effectiveContext.className ?? ''}`
                : 'Pratinjau & Pengisian Absensi'}
            </CardTitle>
            <CardDescription className="space-y-0.5">
              <span className="block">
                Tanggal operasional (WIB):{' '}
                <strong className="text-foreground">
                  {formatJakartaDateLong(date)} ({date})
                </strong>
              </span>
              {effectiveContext?.dormitoryName && (
                <span className="block text-xs">
                  {effectiveContext.dormitoryName}
                  {effectiveContext.slotNumber !== undefined
                    ? ` · Slot #${effectiveContext.slotNumber}`
                    : ''}
                  {effectiveContext.startTime && effectiveContext.endTime
                    ? ` (${effectiveContext.startTime} – ${effectiveContext.endTime} WIB)`
                    : ''}
                  {effectiveContext.teacherName
                    ? ` · Pengajar: ${effectiveContext.teacherName}`
                    : ''}
                </span>
              )}
              {!effectiveContext?.subjectName && (
                <span className="block font-mono text-[11px]">
                  ID Jadwal: {scheduleId}
                </span>
              )}
            </CardDescription>
          </div>
          <CardAction>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={status === 'loading' || isReloading || isSubmitting}
              onClick={() => void onReload()}
            >
              <RefreshCw
                aria-hidden="true"
                size={14}
                className={
                  status === 'loading' || isReloading
                    ? 'animate-spin'
                    : undefined
                }
              />
              Muat Ulang
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="space-y-4">
          {status === 'loading' || status === 'idle' ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" size={16} className="animate-spin" />
              Memuat pratinjau roster absensi…
            </div>
          ) : status === 'forbidden' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>
                Akses Pratinjau Absensi Ditolak
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {errorMessage ??
                    'Pratinjau hanya dapat dibuka oleh pengajar utama atau pengajar pengganti aktif yang memiliki izin attendance:view dan cakupan asrama terkait.'}
                </p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          ) : status === 'not-found' ? (
            <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100">
              <Info aria-hidden="true" className="text-amber-600" />
              <AlertTitle>
                Jadwal Tidak Tersedia Hari Ini
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription className="space-y-1">
                <p>
                  {errorMessage ??
                    'Jadwal tidak ditemukan, berada di luar cakupan Anda, atau tidak berlaku pada hari ini menurut waktu Jakarta.'}
                </p>
                {requestId && (
                  <p className="font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          ) : status === 'conflict' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertTriangle aria-hidden="true" />
              <AlertTitle>
                Jadwal Memerlukan Rekonsiliasi
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  {errorMessage ??
                    'Jadwal ini terdeteksi bentrok aktif atau memiliki interval bermasalah sehingga tidak dapat diisi sebelum direkonsiliasi oleh petugas akademik.'}
                </p>
                {requestId && (
                  <p className="font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          ) : status === 'error' || !data ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>
                Gagal Memuat Pratinjau Absensi
                {errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  {errorMessage ??
                    'Terjadi gangguan layanan saat memuat pratinjau absensi.'}
                </p>
                {requestId && (
                  <p className="font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void onReload()}
                >
                  Coba Lagi
                </Button>
              </AlertDescription>
            </Alert>
          ) : data.alreadySubmitted ? (
            <div className="space-y-4">
              <Alert className="border-emerald-500/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100">
                <CheckCircle2 aria-hidden="true" className="text-emerald-600" />
                <AlertTitle>Absensi Hari Ini Sudah Terisi</AlertTitle>
                <AlertDescription className="space-y-2">
                  {data.records.length === 0 ? (
                    <p>
                      Absensi untuk kelas, slot, dan tanggal ini sudah tercatat
                      dari <strong>data riwayat legacy</strong>, sehingga daftar
                      pratinjau baru kosong dan tidak membentuk pengisian baru.
                      Gunakan halaman koreksi atau riwayat santri untuk
                      meninjau/memperbaiki status.
                    </p>
                  ) : (
                    <p>
                      Absensi untuk jadwal ini telah tersimpan (satu pengisi
                      pertama antara pengajar utama atau pengganti). Perubahan
                      status hanya dapat dilakukan melalui alur{' '}
                      <strong>Koreksi Absensi</strong> oleh petugas berwenang.
                    </p>
                  )}
                  <div className="flex flex-wrap gap-2 pt-1">
                    {canCorrectAttendance && (
                      <Link
                        to={correctionLink}
                        className={buttonVariants({
                          size: 'xs',
                          variant: 'outline',
                        })}
                      >
                        Buka Koreksi Absensi
                      </Link>
                    )}
                    {canViewStudents && (
                      <Link
                        to="/students"
                        className={buttonVariants({
                          size: 'xs',
                          variant: 'outline',
                        })}
                      >
                        Lihat Riwayat Santri
                      </Link>
                    )}
                  </div>
                </AlertDescription>
              </Alert>

              {data.records.length > 0 && (
                <ul className="space-y-2">
                  {data.records.map((rec) => (
                    <li
                      key={rec.recordId ?? rec.studentId}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border/80 bg-card px-3.5 py-2.5"
                    >
                      <div className="min-w-0">
                        <p className="text-sm font-medium text-foreground">
                          {rec.name}
                        </p>
                        <p className="font-mono text-[11px] text-muted-foreground">
                          {rec.recordId
                            ? `Record: ${rec.recordId}`
                            : `Santri: ${rec.studentId}`}
                          {rec.revision !== null
                            ? ` · Rev. ${rec.revision}`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        {rec.status ? (
                          <AttendanceStatusBadge status={rec.status} />
                        ) : (
                          <Badge variant="secondary">Tidak tercatat</Badge>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : records.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center">
              <p className="text-sm font-medium text-foreground">
                Tidak ada santri aktif pada roster kelas ini
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Absensi tidak dapat disimpan karena tidak terdapat santri aktif
                pada kelas yang dijadwalkan.
              </p>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border/70 bg-muted/25 px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant="outline" className="gap-1">
                    <Users aria-hidden="true" size={12} />
                    {summary.selected} / {summary.total} dipilih
                  </Badge>
                  {summary.unselected > 0 && (
                    <Badge
                      variant="outline"
                      className="border-amber-500/40 bg-amber-500/10 text-amber-900 dark:text-amber-200"
                    >
                      Belum dipilih: {summary.unselected}
                    </Badge>
                  )}
                  {summary.legacyDefaults > 0 && (
                    <Badge
                      variant="outline"
                      className="border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200"
                    >
                      Pilihan awal izin legacy: {summary.legacyDefaults}
                    </Badge>
                  )}
                  {summary.conflicts > 0 && (
                    <Badge variant="destructive" className="gap-1">
                      <AlertTriangle aria-hidden="true" size={11} />
                      Konflik izin: {summary.conflicts}
                    </Badge>
                  )}
                </div>
                <span className="text-muted-foreground">
                  Status kosong wajib dipilih sebelum menyimpan
                </span>
              </div>

              {summary.conflicts > 0 && (
                <Alert className="border-amber-500/50 bg-amber-500/10 text-amber-950 dark:text-amber-100">
                  <AlertTriangle
                    aria-hidden="true"
                    className="text-amber-600"
                  />
                  <AlertTitle>
                    Terdapat {summary.conflicts} Santri dengan Konflik Izin
                    Legacy
                  </AlertTitle>
                  <AlertDescription>
                    Santri bertanda <strong>Konflik Izin</strong> memiliki lebih
                    dari satu status izin yang bertentangan, sehingga status
                    awalnya dikosongkan. Pilih status yang sesuai secara manual
                    sebelum menyimpan.
                  </AlertDescription>
                </Alert>
              )}

              {rosterExceedsLimit && (
                <Alert variant="destructive">
                  <AlertCircle aria-hidden="true" />
                  <AlertTitle>Roster Melebihi Batas Maksimal</AlertTitle>
                  <AlertDescription>
                    Roster berisi {records.length} santri, sedangkan maksimal
                    pengiriman absensi adalah {MAX_ATTENDANCE_ROSTER} santri.
                  </AlertDescription>
                </Alert>
              )}

              {!canCreateAttendance && (
                <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100">
                  <Info aria-hidden="true" className="text-amber-600" />
                  <AlertTitle>Mode Pratinjau Saja</AlertTitle>
                  <AlertDescription>
                    Akun Anda memiliki izin membaca pratinjau (
                    <code>attendance:view</code>), tetapi belum memiliki izin{' '}
                    <code>attendance:create</code> untuk menyimpan absensi.
                  </AlertDescription>
                </Alert>
              )}

              {validationError && (
                <Alert variant="destructive">
                  <AlertCircle aria-hidden="true" />
                  <AlertTitle>Periksa Isian Absensi</AlertTitle>
                  <AlertDescription>{validationError}</AlertDescription>
                </Alert>
              )}

              {canCreateAttendance && summary.unselected > 0 && (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary/5 px-3 py-2">
                  <p className="text-xs text-muted-foreground">
                    Tersisa{' '}
                    <strong className="text-foreground">
                      {summary.unselected}
                    </strong>{' '}
                    santri belum dipilih. Pilihan izin UKS/keamanan tidak akan
                    tertimpa.
                  </p>
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    disabled={isSubmitting || isReloading}
                    onClick={markRemainingPresent}
                  >
                    <CheckCheck aria-hidden="true" className="size-4" />
                    Tandai Sisa Hadir ({summary.unselected})
                  </Button>
                </div>
              )}

              <ul className="space-y-3">
                {records.map((rec, index) => {
                  const rowState = draft[rec.studentId] ?? {
                    status: null,
                    note: '',
                  }
                  const isMissing = rowState.status === null

                  return (
                    <li
                      key={rec.studentId}
                      className={`space-y-2.5 rounded-xl border p-3.5 ${
                        rec.permitConflict && isMissing
                          ? 'border-destructive/50 bg-destructive/5'
                          : isMissing
                            ? 'border-amber-500/40 bg-amber-500/5'
                            : 'border-border/80 bg-card'
                      }`}
                    >
                      <div className="flex flex-col justify-between gap-2.5 sm:flex-row sm:items-center">
                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-mono text-xs text-muted-foreground">
                              {index + 1}.
                            </span>
                            <span className="text-sm font-semibold text-foreground">
                              {rec.name}
                            </span>
                            {rec.permitConflict && (
                              <Badge variant="destructive" className="gap-1">
                                <AlertTriangle aria-hidden="true" size={11} />
                                Konflik Izin — Wajib Pilih
                              </Badge>
                            )}
                            {!rec.permitConflict &&
                              (rec.defaultSource === 'LEGACY_PERMIT' ||
                                rec.defaultSource === 'SECURITY_GATE' ||
                                rec.defaultSource === 'HEALTH_VISIT') && (
                                <Badge
                                  variant="outline"
                                  className="border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200"
                                >
                                  {rec.defaultSource === 'HEALTH_VISIT'
                                    ? 'Pilihan Awal: Kunjungan UKS'
                                    : rec.defaultSource === 'SECURITY_GATE'
                                      ? 'Pilihan Awal: Izin Keamanan'
                                      : 'Pilihan Awal: Izin Legacy'}
                                </Badge>
                              )}
                            {isMissing && (
                              <Badge
                                variant="outline"
                                className="border-amber-500/50 text-amber-800 dark:text-amber-200"
                              >
                                Belum dipilih
                              </Badge>
                            )}
                          </div>
                        </div>

                        <div
                          role="radiogroup"
                          aria-label={`Status absensi ${rec.name}`}
                          className="grid grid-cols-2 gap-1.5 sm:flex sm:flex-wrap"
                        >
                          {ATTENDANCE_STATUS_OPTIONS.map((opt) => {
                            const selected = rowState.status === opt
                            return (
                              <Button
                                key={opt}
                                type="button"
                                role="radio"
                                aria-checked={selected}
                                size="sm"
                                variant={selected ? 'default' : 'outline'}
                                className="min-h-9 sm:min-h-8"
                                disabled={!canCreateAttendance || isSubmitting}
                                onClick={() =>
                                  updateRowStatus(rec.studentId, opt)
                                }
                              >
                                {ATTENDANCE_STATUS_LABELS[opt]}
                              </Button>
                            )
                          })}
                        </div>
                      </div>

                      {canCreateAttendance && (
                        <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
                          <Label
                            htmlFor={`attendance-note-${rec.studentId}`}
                            className="shrink-0 text-[11px] text-muted-foreground"
                          >
                            Catatan (opsional):
                          </Label>
                          <Input
                            id={`attendance-note-${rec.studentId}`}
                            type="text"
                            value={rowState.note}
                            onChange={(e) =>
                              updateRowNote(rec.studentId, e.target.value)
                            }
                            placeholder="Catatan singkat kehadiran (tanpa detail medis UKS)…"
                            className="h-7 bg-background text-xs"
                            disabled={isSubmitting}
                          />
                        </div>
                      )}
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </CardContent>

        {status === 'ready' &&
          data &&
          !data.alreadySubmitted &&
          records.length > 0 &&
          canCreateAttendance && (
            <CardFooter className="sticky bottom-0 z-20 flex flex-wrap items-center justify-between gap-3 border-t border-border/80 bg-card/95 backdrop-blur-xs">
              <p className="text-xs text-muted-foreground">
                {summary.unselected > 0
                  ? `Pilih status untuk ${summary.unselected} santri tersisa sebelum menyimpan.`
                  : `Seluruh ${summary.total} santri sudah memiliki status dan siap disimpan.`}
              </p>
              <Button
                type="button"
                size="sm"
                disabled={isSubmitting || isReloading || rosterExceedsLimit}
                onClick={() => void handleSubmit()}
              >
                {isSubmitting ? (
                  <>
                    <Loader2
                      aria-hidden="true"
                      size={14}
                      className="animate-spin"
                    />
                    Menyimpan Absensi…
                  </>
                ) : (
                  <>
                    <Send aria-hidden="true" size={14} />
                    Simpan Absensi ({summary.total} Santri)
                  </>
                )}
              </Button>
            </CardFooter>
          )}
      </Card>
    </div>
  )
}
