import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  AlertTriangle,
  ArrowRightLeft,
  Building2,
  GraduationCap,
  Info,
  Loader2,
  LogOut,
  RefreshCw,
  RotateCcw,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ApiClientError } from '@/lib/api-client'
import {
  assignStudentPlacement,
  exitStudent,
  reactivateStudent,
  refreshStudentIdentity,
  updateStudentExternalMember,
  type Student,
  type StudentExitType,
  type StudentPlacementClass,
  type StudentPlacementDormitory,
} from '../api/students'
import type { PlacementOptionsStatus } from '../hooks/use-student-placement-options'
import { STUDENT_GROUP_LABELS } from '../schemas/student-filters'
import {
  EXIT_TYPE_LABELS,
  EXIT_TYPE_OPTIONS,
  exitStudentFormSchema,
  getTodayJakartaDate,
  placeStudentFormSchema,
  type ExitStudentFormValues,
  type PlaceStudentFormValues,
} from '../schemas/student-mutations'
import {
  StudentFeedbackAlert,
  type StudentMutationFeedback,
} from './StudentFeedbackAlert'

export interface StudentActionsPanelProps {
  student: Student
  optionsStatus: PlacementOptionsStatus
  dormitories: StudentPlacementDormitory[]
  classes: StudentPlacementClass[]
  optionsErrorCode: string | null
  optionsErrorMessage: string | null
  optionsRequestId: string | null
  onRetryOptions: () => Promise<void>
  onMutationSuccess: (feedback: StudentMutationFeedback) => Promise<void>
  onUnauthenticated: () => void
}

function buildErrorFeedback(
  error: unknown,
  title: string,
  overrides: {
    conflictMessage?: string
    unavailableMessage?: string
    notFoundMessage?: string
  } = {},
): StudentMutationFeedback {
  if (error instanceof ApiClientError) {
    const message =
      error.status === 409 && overrides.conflictMessage
        ? overrides.conflictMessage
        : error.status === 503 && overrides.unavailableMessage
          ? overrides.unavailableMessage
          : error.status === 404 && overrides.notFoundMessage
            ? overrides.notFoundMessage
            : error.message
    return {
      kind: error.status === 409 || error.status === 503 ? 'warning' : 'error',
      title,
      message,
      code: error.code,
      requestId: error.requestId,
    }
  }
  return {
    kind: 'error',
    title,
    message: 'Terjadi gangguan saat menghubungi server.',
    code: 'SERVICE_UNAVAILABLE',
  }
}

export function StudentActionsPanel({
  student,
  optionsStatus,
  dormitories,
  classes,
  optionsErrorCode,
  optionsErrorMessage,
  optionsRequestId,
  onRetryOptions,
  onMutationSuccess,
  onUnauthenticated,
}: StudentActionsPanelProps) {
  const canPlaceInitially = student.status === 'ACTIVE' && student.class === null
  const canExit = student.status === 'ACTIVE'
  const canReactivate = student.status !== 'ACTIVE'

  const defaultTab: 'placement' | 'exit' | 'reactivate' = canReactivate
    ? 'reactivate'
    : canPlaceInitially
      ? 'placement'
      : 'exit'

  const [activeTab, setActiveTab] = useState<
    'placement' | 'exit' | 'reactivate'
  >(defaultTab)
  const [confirmExitValues, setConfirmExitValues] =
    useState<ExitStudentFormValues | null>(null)
  const [feedback, setFeedback] = useState<StudentMutationFeedback | null>(null)
  const [runningAction, setRunningAction] = useState<
    null | 'refresh' | 'externalMember' | 'placement' | 'exit' | 'reactivate'
  >(null)
  const [manualMemberId, setManualMemberId] = useState(
    student.externalMemberId ?? '',
  )
  const [memberIdValidationError, setMemberIdValidationError] = useState<
    string | null
  >(null)

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  const memberKey = `${student.id}:${student.externalMemberId ?? ''}`
  const [prevMemberKey, setPrevMemberKey] = useState(memberKey)
  if (prevMemberKey !== memberKey) {
    setPrevMemberKey(memberKey)
    setManualMemberId(student.externalMemberId ?? '')
    setMemberIdValidationError(null)
  }

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const isMutating = runningAction !== null

  const groupDormitories = useMemo(
    () =>
      dormitories.filter((dorm) => dorm.groupScope === student.groupScope),
    [dormitories, student.groupScope],
  )

  const initialDormitoryId =
    canPlaceInitially && student.dormitory ? student.dormitory.id : ''

  const placeForm = useForm<PlaceStudentFormValues>({
    resolver: zodResolver(placeStudentFormSchema),
    defaultValues: {
      date: getTodayJakartaDate(),
      dormitoryId: initialDormitoryId,
      classId: '',
      notes: '',
    },
  })

  const exitForm = useForm<ExitStudentFormValues>({
    resolver: zodResolver(exitStudentFormSchema),
    defaultValues: {
      exitType: 'GRADUATED',
      exitDate: getTodayJakartaDate(),
      exitReason: '',
      exitNotes: '',
    },
  })

  const selectedPlaceDormId =
    useWatch({ control: placeForm.control, name: 'dormitoryId' }) ?? ''
  const selectedPlaceClassId =
    useWatch({ control: placeForm.control, name: 'classId' }) ?? ''
  const selectedExitType =
    useWatch({ control: exitForm.control, name: 'exitType' }) ?? 'GRADUATED'

  const effectivePlaceDormId =
    activeTab === 'placement' && student.dormitory
      ? student.dormitory.id
      : selectedPlaceDormId

  const availableClassesForDorm = useMemo(() => {
    if (!effectivePlaceDormId) {
      return []
    }
    return classes.filter((cls) => cls.dormitoryId === effectivePlaceDormId)
  }, [classes, effectivePlaceDormId])

  const selectedDormName = useMemo(() => {
    if (activeTab === 'placement' && student.dormitory) {
      return student.dormitory.name
    }
    return (
      groupDormitories.find((dorm) => dorm.id === selectedPlaceDormId)?.name ??
      null
    )
  }, [activeTab, student.dormitory, groupDormitories, selectedPlaceDormId])

  const selectedClassLabel = useMemo(() => {
    const found = availableClassesForDorm.find(
      (cls) => cls.id === selectedPlaceClassId,
    )
    return found ? `${found.name} — ${found.trackName}` : null
  }, [availableClassesForDorm, selectedPlaceClassId])

  const handleRefreshIdentity = async () => {
    if (isMutating || !student.externalMemberId) {
      return
    }
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setRunningAction('refresh')
    setFeedback(null)

    try {
      const response = await refreshStudentIdentity(
        student.id,
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) {
        return
      }
      await onMutationSuccess({
        kind: 'success',
        title: 'Identitas Santri Disegarkan',
        message:
          'Nama dan NIS telah disinkronkan ulang dari sumber identitas anggota.',
        requestId: response.meta.requestId || null,
      })
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) {
        return
      }
      if (error instanceof ApiClientError && error.status === 401) {
        onUnauthenticated()
        return
      }
      setFeedback(
        buildErrorFeedback(error, 'Gagal Menyegarkan Identitas', {
          conflictMessage:
            'Identitas anggota memerlukan rekonsiliasi: terjadi perubahan kelompok, duplikasi NIS/ID, atau data ambigu di sumber eksternal.',
          unavailableMessage:
            'Layanan identitas anggota eksternal belum dikonfigurasi atau sedang tidak tersedia. Data hasil migrasi tetap dapat dilihat.',
          notFoundMessage:
            'Santri atau identitas anggota tidak ditemukan pada sumber eksternal atau di luar cakupan Anda.',
        }),
      )
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
      }
      if (mountedRef.current) {
        setRunningAction(null)
      }
    }
  }

  const handleSaveExternalMemberId = async (
    event: React.FormEvent<HTMLFormElement>,
  ) => {
    event.preventDefault()
    if (isMutating) {
      return
    }
    const trimmed = manualMemberId.trim()
    if (trimmed.length > 255) {
      setMemberIdValidationError(
        'ID Anggota maksimal terdiri dari 255 karakter.',
      )
      return
    }
    setMemberIdValidationError(null)
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setRunningAction('externalMember')
    setFeedback(null)

    try {
      const response = await updateStudentExternalMember(
        student.id,
        { externalMemberId: trimmed.length > 0 ? trimmed : null },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) {
        return
      }
      await onMutationSuccess({
        kind: 'success',
        title: trimmed
          ? 'ID Anggota Integrasi Diperbarui'
          : 'ID Anggota Integrasi Dikosongkan',
        message: trimmed
          ? `ID Anggota integrasi berhasil disimpan sebagai ${trimmed}.`
          : 'ID Anggota integrasi telah dikosongkan.',
        requestId: response.meta.requestId || null,
      })
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) {
        return
      }
      if (error instanceof ApiClientError && error.status === 401) {
        onUnauthenticated()
        return
      }
      setFeedback(
        buildErrorFeedback(error, 'Gagal Menyimpan ID Anggota', {
          conflictMessage:
            'ID Anggota tersebut sudah digunakan oleh santri lain. Periksa kembali agar tetap unik.',
        }),
      )
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
      }
      if (mountedRef.current) {
        setRunningAction(null)
      }
    }
  }

  const handleSubmitPlacement = async (values: PlaceStudentFormValues) => {
    if (isMutating) {
      return
    }
    const mode = activeTab === 'reactivate' ? 'reactivate' : 'placement'
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setRunningAction(mode)
    setFeedback(null)

    const payload = {
      date: values.date,
      dormitoryId:
        mode === 'placement' && student.dormitory
          ? student.dormitory.id
          : values.dormitoryId,
      classId: values.classId,
      notes: values.notes.trim().length > 0 ? values.notes.trim() : null,
    }

    try {
      const response =
        mode === 'reactivate'
          ? await reactivateStudent(student.id, payload, controller.signal)
          : await assignStudentPlacement(student.id, payload, controller.signal)
      if (!mountedRef.current || controllerRef.current !== controller) {
        return
      }
      await onMutationSuccess({
        kind: 'success',
        title:
          mode === 'reactivate'
            ? 'Santri Berhasil Direaktivasi'
            : 'Penempatan Awal Berhasil Disimpan',
        message:
          mode === 'reactivate'
            ? 'Status santri kembali Aktif pada asrama dan kelas tujuan tanpa menghapus riwayat lama.'
            : 'Penempatan asrama dan kelas awal santri telah dicatat.',
        requestId: response.meta.requestId || null,
      })
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) {
        return
      }
      if (error instanceof ApiClientError && error.status === 401) {
        onUnauthenticated()
        return
      }
      setFeedback(
        buildErrorFeedback(
          error,
          mode === 'reactivate'
            ? 'Gagal Mereaktivasi Santri'
            : 'Gagal Menyimpan Penempatan Awal',
          {
            conflictMessage:
              'Status atau urutan tanggal riwayat santri bertabrakan sehingga memerlukan rekonsiliasi. Periksa tanggal pada riwayat di bawah.',
            notFoundMessage:
              'Santri, asrama, atau kelas tidak ditemukan atau berada di luar cakupan kelompok/asrama Anda.',
          },
        ),
      )
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
      }
      if (mountedRef.current) {
        setRunningAction(null)
      }
    }
  }

  const handleRequestExitConfirmation = (values: ExitStudentFormValues) => {
    setFeedback(null)
    setConfirmExitValues(values)
  }

  const handleConfirmExit = async () => {
    if (isMutating || !confirmExitValues) {
      return
    }
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setRunningAction('exit')
    setFeedback(null)

    const payload = {
      exitType: confirmExitValues.exitType,
      exitDate: confirmExitValues.exitDate,
      exitReason:
        confirmExitValues.exitReason.trim().length > 0
          ? confirmExitValues.exitReason.trim()
          : null,
      exitNotes:
        confirmExitValues.exitNotes.trim().length > 0
          ? confirmExitValues.exitNotes.trim()
          : null,
    }

    try {
      const response = await exitStudent(student.id, payload, controller.signal)
      if (!mountedRef.current || controllerRef.current !== controller) {
        return
      }
      setConfirmExitValues(null)
      await onMutationSuccess({
        kind: 'success',
        title: 'Status Keluar / Lulus Berhasil Dicatat',
        message: `Santri telah ditandai ${EXIT_TYPE_LABELS[confirmExitValues.exitType]} dan penempatan aktifnya ditutup secara atomik.`,
        requestId: response.meta.requestId || null,
      })
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) {
        return
      }
      if (error instanceof ApiClientError && error.status === 401) {
        onUnauthenticated()
        return
      }
      setConfirmExitValues(null)
      setFeedback(
        buildErrorFeedback(error, 'Gagal Mencatat Status Keluar', {
          conflictMessage:
            'Status atau urutan tanggal riwayat santri bertabrakan sehingga memerlukan rekonsiliasi. Periksa tanggal keluar terhadap riwayat aktif.',
          notFoundMessage:
            'Santri tidak ditemukan atau berada di luar cakupan kelompok/asrama Anda.',
        }),
      )
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
      }
      if (mountedRef.current) {
        setRunningAction(null)
      }
    }
  }

  const needsOptionsForCurrentTab =
    activeTab === 'placement' || activeTab === 'reactivate'
  const optionsUnavailable =
    needsOptionsForCurrentTab &&
    (optionsStatus === 'error' || optionsStatus === 'forbidden')
  const optionsLoading =
    needsOptionsForCurrentTab && optionsStatus === 'loading'

  return (
    <section aria-label="Aksi pengelolaan santri" className="space-y-4">
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <ArrowRightLeft aria-hidden="true" size={19} />
              </div>
              <div>
                <CardTitle>Tindakan Identitas &amp; Status Akademik</CardTitle>
                <CardDescription>
                  Segarkan identitas dari sumber anggota, tetapkan penempatan
                  awal, atau catat transisi keluar/lulus dan reaktivasi.
                </CardDescription>
              </div>
            </div>

            <CardAction>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isMutating || !student.externalMemberId}
                onClick={() => void handleRefreshIdentity()}
                title={
                  student.externalMemberId
                    ? 'Sinkronkan nama dan NIS terbaru dari layanan identitas anggota'
                    : 'Santri belum memiliki ID Anggota integrasi'
                }
              >
                {runningAction === 'refresh' ? (
                  <>
                    <Loader2
                      aria-hidden="true"
                      size={14}
                      className="animate-spin"
                    />
                    Menyegarkan…
                  </>
                ) : (
                  <>
                    <RefreshCw aria-hidden="true" size={14} />
                    Segarkan Identitas
                  </>
                )}
              </Button>
            </CardAction>
          </div>
        </CardHeader>

        <CardContent className="space-y-5 pt-4">
          <StudentFeedbackAlert feedback={feedback} />

          {!student.externalMemberId && (
            <p className="text-xs text-muted-foreground">
              Penyegaran identitas otomatis belum aktif karena ID Anggota
              integrasi masih kosong. Isi ID Anggota secara manual di bawah ini
              jika sudah tersedia dari sistem keanggotaan.
            </p>
          )}

          <form
            onSubmit={(event) => void handleSaveExternalMemberId(event)}
            noValidate
            className="space-y-3 rounded-xl border border-border/80 bg-muted/20 p-4"
          >
            <div>
              <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Edit Manual ID Anggota Integrasi
              </h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                Tetapkan atau ubah ID Anggota eksternal santri. Kosongkan isian
                lalu simpan bila ingin melepas tautan.
              </p>
            </div>
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="student-external-member-id">
                  ID Anggota Eksternal
                </Label>
                <Input
                  id="student-external-member-id"
                  type="text"
                  value={manualMemberId}
                  onChange={(e) => {
                    setManualMemberId(e.target.value)
                    setMemberIdValidationError(null)
                  }}
                  placeholder="Contoh: AGT-2026-0001"
                  disabled={isMutating}
                />
              </div>
              <Button
                type="submit"
                size="sm"
                variant="outline"
                disabled={
                  isMutating ||
                  manualMemberId.trim() === (student.externalMemberId ?? '')
                }
              >
                {runningAction === 'externalMember' ? (
                  <>
                    <Loader2
                      aria-hidden="true"
                      size={14}
                      className="animate-spin"
                    />
                    Menyimpan…
                  </>
                ) : (
                  'Simpan ID Anggota'
                )}
              </Button>
            </div>
            {memberIdValidationError && (
              <p className="text-xs font-medium text-destructive">
                {memberIdValidationError}
              </p>
            )}
          </form>

          {/* Action selector buttons when multiple actions apply */}
          {canPlaceInitially && canExit && (
            <Tabs
              value={activeTab}
              onValueChange={(next) => {
                const nextTab = next as 'placement' | 'exit'
                setActiveTab(nextTab)
                if (nextTab === 'placement') {
                  setConfirmExitValues(null)
                }
                setFeedback(null)
              }}
            >
              <TabsList
                aria-label="Pilih tindakan status santri"
                className="h-auto flex-wrap"
              >
                <TabsTrigger value="placement" disabled={isMutating}>
                  <GraduationCap aria-hidden="true" className="size-3.5" />
                  Penempatan Awal
                </TabsTrigger>
                <TabsTrigger value="exit" disabled={isMutating}>
                  <LogOut aria-hidden="true" className="size-3.5" />
                  Catat Keluar / Lulus
                </TabsTrigger>
              </TabsList>
            </Tabs>
          )}

          {student.status === 'ACTIVE' && student.class !== null && (
            <Alert className="bg-muted/35">
              <Info aria-hidden="true" />
              <AlertTitle>Penempatan Aktif Sudah Terisi</AlertTitle>
              <AlertDescription className="space-y-1.5">
                <p>
                  Santri sudah ditempatkan di{' '}
                  <strong>{student.dormitory?.name ?? 'asrama aktif'}</strong> —{' '}
                  <strong>{student.class.name}</strong>. Untuk pindah kelas,
                  naik fan, atau pindah asrama, gunakan halaman{' '}
                  <Link
                    to="/academic/enrollments"
                    className="font-medium text-primary underline underline-offset-4"
                  >
                    Perpindahan &amp; Kenaikan Santri
                  </Link>
                  .
                </p>
              </AlertDescription>
            </Alert>
          )}

          {/* Placement options loading or blocked error */}
          {optionsLoading ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-xl border border-border/70 bg-muted/20 py-8 text-center">
              <Loader2
                aria-hidden="true"
                className="animate-spin text-primary"
                size={20}
              />
              <p role="status" aria-live="polite" className="text-xs font-medium">
                Memuat opsi asrama dan kelas penempatan…
              </p>
            </div>
          ) : optionsUnavailable ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  Gagal Memuat Opsi Penempatan (
                  {optionsErrorCode ?? 'SERVICE_UNAVAILABLE'})
                </span>
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void onRetryOptions()}
                >
                  <RefreshCw aria-hidden="true" size={12} />
                  Coba lagi
                </Button>
              </AlertTitle>
              <AlertDescription>
                <p>
                  {optionsErrorMessage ??
                    'Formulir penempatan ditahan hingga katalog asrama dan kelas berhasil dimuat.'}
                </p>
                {optionsRequestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {optionsRequestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          ) : null}

          {/* Initial Placement OR Reactivation Form */}
          {needsOptionsForCurrentTab &&
            optionsStatus === 'ready' &&
            ((activeTab === 'placement' && canPlaceInitially) ||
              (activeTab === 'reactivate' && canReactivate)) && (
              <form
                onSubmit={(e) =>
                  void placeForm.handleSubmit(handleSubmitPlacement)(e)
                }
                noValidate
                className="space-y-4 rounded-xl border border-border/80 bg-muted/20 p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-sm font-semibold text-foreground">
                      {activeTab === 'reactivate'
                        ? 'Reaktivasi Santri Nonaktif'
                        : 'Penempatan Awal Asrama & Kelas'}
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      {activeTab === 'reactivate'
                        ? 'Mengaktifkan kembali santri pada asrama dan kelas dalam cakupan Anda tanpa menghapus riwayat lama.'
                        : student.dormitory
                          ? `Santri sudah berada di ${student.dormitory.name}. Pilih kelas yang berada di dalam asrama tersebut.`
                          : 'Pilih asrama dan kelas awal sesuai kelompok santri.'}
                    </p>
                  </div>
                  <Badge variant="outline" className="text-[11px]">
                    Kelompok {STUDENT_GROUP_LABELS[student.groupScope]}
                  </Badge>
                </div>

                <div className="grid gap-4 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="student-place-date">
                      {activeTab === 'reactivate'
                        ? 'Tanggal Reaktivasi (WIB)'
                        : 'Tanggal Penempatan (WIB)'}
                    </Label>
                    <Input
                      id="student-place-date"
                      type="date"
                      className="bg-background"
                      aria-invalid={Boolean(placeForm.formState.errors.date)}
                      aria-describedby={
                        placeForm.formState.errors.date
                          ? 'student-place-date-error'
                          : undefined
                      }
                      disabled={isMutating}
                      {...placeForm.register('date')}
                    />
                    {placeForm.formState.errors.date?.message && (
                      <p
                        id="student-place-date-error"
                        className="text-xs font-medium text-destructive"
                      >
                        {placeForm.formState.errors.date.message}
                      </p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="student-place-dormitory">
                      <Building2
                        aria-hidden="true"
                        size={13}
                        className="inline"
                      />{' '}
                      Asrama
                    </Label>
                    {activeTab === 'placement' && student.dormitory ? (
                      <div className="space-y-1">
                        <Input
                          id="student-place-dormitory"
                          value={student.dormitory.name}
                          readOnly
                          disabled
                          className="bg-muted/60"
                        />
                        <p className="text-[11px] text-muted-foreground">
                          Asrama terkunci mengikuti penempatan saat ini
                          (perpindahan antar asrama tersedia di V0c).
                        </p>
                      </div>
                    ) : (
                      <>
                        <Select
                          value={selectedPlaceDormId || '__none__'}
                          onValueChange={(value) => {
                            if (value === null) {
                              return
                            }
                            const nextDormId =
                              value === '__none__' ? '' : value
                            placeForm.setValue('dormitoryId', nextDormId, {
                              shouldValidate: true,
                            })
                            placeForm.setValue('classId', '', {
                              shouldValidate: false,
                            })
                            placeForm.clearErrors('classId')
                          }}
                          disabled={isMutating || groupDormitories.length === 0}
                        >
                          <SelectTrigger
                            id="student-place-dormitory"
                            className="w-full bg-background"
                            aria-invalid={Boolean(
                              placeForm.formState.errors.dormitoryId,
                            )}
                          >
                            <SelectValue>
                              {selectedDormName ?? 'Pilih asrama…'}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="__none__">
                              Pilih asrama…
                            </SelectItem>
                            {groupDormitories.map((dorm) => (
                              <SelectItem key={dorm.id} value={dorm.id}>
                                {dorm.name}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                        {placeForm.formState.errors.dormitoryId?.message && (
                          <p className="text-xs font-medium text-destructive">
                            {placeForm.formState.errors.dormitoryId.message}
                          </p>
                        )}
                      </>
                    )}
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="student-place-class">
                      <GraduationCap
                        aria-hidden="true"
                        size={13}
                        className="inline"
                      />{' '}
                      Kelas Akademik
                    </Label>
                    <Select
                      value={selectedPlaceClassId || '__none__'}
                      onValueChange={(value) => {
                        if (value === null) {
                          return
                        }
                        placeForm.setValue(
                          'classId',
                          value === '__none__' ? '' : value,
                          { shouldValidate: true },
                        )
                      }}
                      disabled={
                        isMutating ||
                        !effectivePlaceDormId ||
                        availableClassesForDorm.length === 0
                      }
                    >
                      <SelectTrigger
                        id="student-place-class"
                        className="w-full bg-background"
                        aria-invalid={Boolean(
                          placeForm.formState.errors.classId,
                        )}
                      >
                        <SelectValue>
                          {selectedClassLabel ??
                            (effectivePlaceDormId
                              ? availableClassesForDorm.length > 0
                                ? 'Pilih kelas…'
                                : 'Tidak ada kelas terdaftar di asrama ini'
                              : 'Pilih asrama terlebih dahulu…')}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">Pilih kelas…</SelectItem>
                        {availableClassesForDorm.map((cls) => (
                          <SelectItem key={cls.id} value={cls.id}>
                            {cls.name} — {cls.trackName}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                    {placeForm.formState.errors.classId?.message && (
                      <p className="text-xs font-medium text-destructive">
                        {placeForm.formState.errors.classId.message}
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      Hanya kelas berstatus <strong>Aktif</strong> (
                      <code>active=true</code>) yang dapat menjadi tujuan; kelas
                      nonaktif atau legacy tanpa status tidak ditawarkan.
                    </p>
                    {effectivePlaceDormId &&
                      availableClassesForDorm.length === 0 && (
                        <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                          Tidak ada kelas aktif yang tersedia pada asrama ini.
                          Aktifkan atau buat kelas baru terlebih dahulu di menu{' '}
                          <Link
                            to="/academic/dormitories"
                            className="underline underline-offset-4"
                          >
                            Asrama, Fan &amp; Kelas
                          </Link>
                          .
                        </p>
                      )}
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="student-place-notes">
                      Catatan (Opsional)
                    </Label>
                    <Input
                      id="student-place-notes"
                      type="text"
                      placeholder="Catatan penempatan atau keterangan reaktivasi…"
                      className="bg-background"
                      aria-invalid={Boolean(placeForm.formState.errors.notes)}
                      disabled={isMutating}
                      {...placeForm.register('notes')}
                    />
                    {placeForm.formState.errors.notes?.message && (
                      <p className="text-xs font-medium text-destructive">
                        {placeForm.formState.errors.notes.message}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex justify-end">
                  <Button
                    type="submit"
                    disabled={
                      isMutating ||
                      (Boolean(effectivePlaceDormId) &&
                        availableClassesForDorm.length === 0)
                    }
                  >
                    {runningAction === 'placement' ||
                    runningAction === 'reactivate' ? (
                      <>
                        <Loader2
                          aria-hidden="true"
                          size={14}
                          className="animate-spin"
                        />
                        Menyimpan…
                      </>
                    ) : activeTab === 'reactivate' ? (
                      <>
                        <RotateCcw aria-hidden="true" size={14} />
                        Reaktivasi Santri
                      </>
                    ) : (
                      <>
                        <GraduationCap aria-hidden="true" size={14} />
                        Simpan Penempatan Awal
                      </>
                    )}
                  </Button>
                </div>
              </form>
            )}

          {/* Exit / Graduation Form */}
          {activeTab === 'exit' && canExit && (
            <form
              onSubmit={(e) =>
                void exitForm.handleSubmit(handleRequestExitConfirmation)(e)
              }
              noValidate
              className="space-y-4 rounded-xl border border-border/80 bg-muted/20 p-4"
            >
              <div>
                <h3 className="text-sm font-semibold text-foreground">
                  Catat Keluar / Lulus Santri
                </h3>
                <p className="text-xs text-muted-foreground">
                  Menutup penempatan kelas dan asrama aktif secara atomik serta
                  mencatat alasan pada riwayat santri.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="student-exit-type">Jenis Keluar</Label>
                  <Select
                    value={selectedExitType}
                    onValueChange={(value) => {
                      if (value === null) {
                        return
                      }
                      exitForm.setValue('exitType', value as StudentExitType, {
                        shouldValidate: true,
                      })
                      setConfirmExitValues(null)
                    }}
                    disabled={isMutating}
                  >
                    <SelectTrigger
                      id="student-exit-type"
                      className="w-full bg-background"
                    >
                      <SelectValue>
                        {EXIT_TYPE_LABELS[selectedExitType]}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {EXIT_TYPE_OPTIONS.map((opt) => (
                        <SelectItem key={opt} value={opt}>
                          {EXIT_TYPE_LABELS[opt]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="student-exit-date">
                    Tanggal Keluar (WIB)
                  </Label>
                  <Input
                    id="student-exit-date"
                    type="date"
                    className="bg-background"
                    aria-invalid={Boolean(exitForm.formState.errors.exitDate)}
                    aria-describedby={
                      exitForm.formState.errors.exitDate
                        ? 'student-exit-date-error'
                        : undefined
                    }
                    disabled={isMutating}
                    {...exitForm.register('exitDate')}
                  />
                  {exitForm.formState.errors.exitDate?.message && (
                    <p
                      id="student-exit-date-error"
                      className="text-xs font-medium text-destructive"
                    >
                      {exitForm.formState.errors.exitDate.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="student-exit-reason">
                    Alasan Keluar{' '}
                    {selectedExitType === 'GRADUATED'
                      ? '(Opsional untuk Lulus)'
                      : '(Wajib)'}
                  </Label>
                  <Input
                    id="student-exit-reason"
                    type="text"
                    placeholder={
                      selectedExitType === 'GRADUATED'
                        ? 'Opsional, mis. Lulus tahun ajaran 2026'
                        : 'Jelaskan alasan keluar/pindah santri…'
                    }
                    className="bg-background"
                    aria-invalid={Boolean(exitForm.formState.errors.exitReason)}
                    aria-describedby={
                      exitForm.formState.errors.exitReason
                        ? 'student-exit-reason-error'
                        : undefined
                    }
                    disabled={isMutating}
                    {...exitForm.register('exitReason')}
                  />
                  {exitForm.formState.errors.exitReason?.message && (
                    <p
                      id="student-exit-reason-error"
                      className="text-xs font-medium text-destructive"
                    >
                      {exitForm.formState.errors.exitReason.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="student-exit-notes">
                    Catatan Tambahan (Opsional)
                  </Label>
                  <Input
                    id="student-exit-notes"
                    type="text"
                    placeholder="Keterangan administratif tambahan…"
                    className="bg-background"
                    aria-invalid={Boolean(exitForm.formState.errors.exitNotes)}
                    disabled={isMutating}
                    {...exitForm.register('exitNotes')}
                  />
                  {exitForm.formState.errors.exitNotes?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {exitForm.formState.errors.exitNotes.message}
                    </p>
                  )}
                </div>
              </div>

              {confirmExitValues ? (
                <Alert className="border-amber-500/50 bg-amber-500/10">
                  <AlertTriangle
                    aria-hidden="true"
                    className="text-amber-600"
                  />
                  <AlertTitle>Konfirmasi Penutupan Penempatan Aktif</AlertTitle>
                  <AlertDescription className="space-y-3">
                    <p>
                      Anda akan menandai <strong>{student.name}</strong> sebagai{' '}
                      <strong>
                        {EXIT_TYPE_LABELS[confirmExitValues.exitType]}
                      </strong>{' '}
                      per tanggal{' '}
                      <span className="font-mono">
                        {confirmExitValues.exitDate}
                      </span>
                      . Penempatan asrama dan kelas aktif akan ditutup secara
                      atomik.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={isMutating}
                        onClick={() => void handleConfirmExit()}
                      >
                        {runningAction === 'exit' ? (
                          <>
                            <Loader2
                              aria-hidden="true"
                              size={14}
                              className="animate-spin"
                            />
                            Memproses…
                          </>
                        ) : (
                          'Ya, Catat Keluar / Lulus'
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isMutating}
                        onClick={() => setConfirmExitValues(null)}
                      >
                        Batal
                      </Button>
                    </div>
                  </AlertDescription>
                </Alert>
              ) : (
                <div className="flex justify-end">
                  <Button
                    type="submit"
                    variant="destructive"
                    disabled={isMutating}
                  >
                    <LogOut aria-hidden="true" size={14} />
                    Catat Keluar / Lulus
                  </Button>
                </div>
              )}
            </form>
          )}
        </CardContent>

        <CardFooter className="text-xs text-muted-foreground">
          Seluruh perubahan status, penempatan, dan penyegaran identitas dicatat
          secara atomik ke audit aktivitas.
        </CardFooter>
      </Card>
    </section>
  )
}
