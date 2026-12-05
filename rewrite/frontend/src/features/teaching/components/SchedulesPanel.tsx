import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  CalendarDays,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Clock,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  Repeat2,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  fetchDormitoryStructure,
  type AcademicStructure,
  type AcademicStructureSubject,
} from '@/features/academic'
import type { AccessDormitory } from '@/features/access'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  closeSchedule,
  createSchedule,
  fetchScheduleSlotsList,
  type ScheduleConflict,
  type ScheduleItem,
  type ScheduleSlotItem,
} from '../api/teaching'
import type {
  ScheduleActiveFilter,
  ScheduleFiltersState,
  SchedulesListStatus,
} from '../hooks/use-schedules-list'
import {
  byteLength,
  createScheduleFormSchema,
  DAY_OF_WEEK_OPTIONS,
  formatDayOfWeek,
  formatIsoUtcToJakarta,
  formatScheduleTimestamp,
  isUncertainMutationError,
  teachingSearchFormSchema,
  type CreateScheduleFormValues,
  type ScheduleDisplayZone,
  type SearchOnlyFormValues,
} from '../schemas/teaching-schemas'
import { ScheduleConflictsBox } from './ScheduleConflictsBox'
import {
  TeachingFeedbackAlert,
  type TeachingMutationFeedback,
} from './TeachingFeedbackAlert'
import { TeacherSearchSelect } from './TeacherSearchSelect'

const ALL_VALUE = '__all__'
const NONE_VALUE = '__none__'

export interface SchedulesPanelProps {
  status: SchedulesListStatus
  schedules: ScheduleItem[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  page: number
  filters: ScheduleFiltersState
  manageableDormitories: AccessDormitory[]
  accessReady: boolean
  canViewTeachers: boolean
  canViewSlots: boolean
  canViewDormitoryStructure: boolean
  canCreateSchedule: boolean
  canEditSchedule: boolean
  canCloseSchedule: boolean
  canViewAttendance?: boolean
  onPageChange: (page: number) => void
  onApplyFilters: (filters: ScheduleFiltersState) => void
  onResetFilters: () => void
  onRetry: () => Promise<void>
  onUnauthenticated: () => void
}

interface PendingScheduleConflicts {
  values: CreateScheduleFormValues
  replacesSchedule: ScheduleItem | null
  conflicts: ScheduleConflict[]
  requestId: string | null
}

interface ActiveClassOption {
  id: string
  name: string
  trackName: string
  subjects: AcademicStructureSubject[]
}

/**
 * Fetches every active schedule slot belonging to `dormitoryId` across all pages
 * without an arbitrary page cap. Uses server-side `search` by dormitory name
 * (supported by GET /api/v1/schedule-slots) whenever it fits within 100 bytes
 * to avoid scanning unrelated dormitories.
 */
async function fetchAllDormitorySlots(
  dormitoryId: string,
  dormitoryName: string | undefined,
  signal: AbortSignal,
): Promise<ScheduleSlotItem[]> {
  const trimmedName = dormitoryName?.trim() ?? ''
  const search =
    trimmedName.length > 0 && byteLength(trimmedName) <= 100
      ? trimmedName
      : undefined

  const firstPage = await fetchScheduleSlotsList(
    { page: 1, limit: 100, ...(search ? { search } : {}) },
    signal,
  )
  const byId = new Map<string, ScheduleSlotItem>()
  for (const slot of firstPage.items) {
    if (slot.dormitoryId === dormitoryId) {
      byId.set(slot.id, slot)
    }
  }

  for (let p = 2; p <= firstPage.pagination.totalPages; p += 1) {
    if (signal.aborted) break
    const nextPage = await fetchScheduleSlotsList(
      { page: p, limit: 100, ...(search ? { search } : {}) },
      signal,
    )
    for (const slot of nextPage.items) {
      if (slot.dormitoryId === dormitoryId) {
        byId.set(slot.id, slot)
      }
    }
  }

  return Array.from(byId.values()).sort((a, b) => a.slotNumber - b.slotNumber)
}

function groupBadge(group: 'PUTRA' | 'PUTRI') {
  return (
    <Badge
      variant="outline"
      className={
        group === 'PUTRA'
          ? 'border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200'
          : 'border-rose-500/40 bg-rose-500/10 text-rose-800 dark:text-rose-200'
      }
    >
      {group}
    </Badge>
  )
}

export function SchedulesPanel({
  status,
  schedules,
  pagination,
  requestId,
  errorCode,
  errorMessage,
  page,
  filters,
  manageableDormitories,
  accessReady,
  canViewTeachers,
  canViewSlots,
  canViewDormitoryStructure,
  canCreateSchedule,
  canEditSchedule,
  canCloseSchedule,
  canViewAttendance = false,
  onPageChange,
  onApplyFilters,
  onResetFilters,
  onRetry,
  onUnauthenticated,
}: SchedulesPanelProps) {
  const [displayZone, setDisplayZone] = useState<ScheduleDisplayZone>('WIB')
  const [showForm, setShowForm] = useState(false)
  const [replacesSchedule, setReplacesSchedule] =
    useState<ScheduleItem | null>(null)
  const [closingSchedule, setClosingSchedule] = useState<ScheduleItem | null>(
    null,
  )
  const [pendingConflicts, setPendingConflicts] =
    useState<PendingScheduleConflicts | null>(null)
  const [isMutating, setIsMutating] = useState(false)
  const [feedback, setFeedback] = useState<TeachingMutationFeedback | null>(
    null,
  )
  const [depsReloadTick, setDepsReloadTick] = useState(0)

  const missingFormReadRequirements = useMemo(() => {
    if (!accessReady) return []
    const missing: Array<{ permission: string; description: string }> = []
    if (!canViewDormitoryStructure) {
      missing.push({
        permission: 'dormitory:view',
        description: 'membaca struktur kelas aktif dan mata pelajaran',
      })
    }
    if (!canViewTeachers) {
      missing.push({
        permission: 'teacher:view atau dormitory.teacher:view',
        description: 'membaca daftar pengajar aktif',
      })
    }
    if (!canViewSlots) {
      missing.push({
        permission: 'dormitory.schedule:view',
        description: 'membaca daftar slot waktu asrama',
      })
    }
    return missing
  }, [accessReady, canViewDormitoryStructure, canViewTeachers, canViewSlots])

  const hasMissingFormReadPermissions = missingFormReadRequirements.length > 0
  const allowFetchStructure = !accessReady || canViewDormitoryStructure
  const allowFetchSlots = !accessReady || canViewSlots
  const allowFetchTeachers = !accessReady || canViewTeachers

  // Draft filter states (synced cleanly when external filters reset/change)
  const filterSyncKey = `${filters.search}::${filters.dormitoryId}::${filters.teacherId}::${filters.classId}::${filters.active}`
  const [prevFilterSyncKey, setPrevFilterSyncKey] = useState(filterSyncKey)
  const [draftDormId, setDraftDormId] = useState(filters.dormitoryId)
  const [draftTeacherId, setDraftTeacherId] = useState(filters.teacherId)
  const [draftClassId, setDraftClassId] = useState(filters.classId)
  const [draftActive, setDraftActive] = useState<ScheduleActiveFilter>(
    filters.active,
  )

  if (prevFilterSyncKey !== filterSyncKey) {
    setPrevFilterSyncKey(filterSyncKey)
    setDraftDormId(filters.dormitoryId)
    setDraftTeacherId(filters.teacherId)
    setDraftClassId(filters.classId)
    setDraftActive(filters.active)
  }

  // Filter reference data
  const [filterClassesState, setFilterClassesState] = useState<{
    dormId: string
    items: Array<{ id: string; name: string; active: boolean | null }>
    loading: boolean
  }>({ dormId: '', items: [], loading: false })

  // Form dependency data (structure & slots; teachers handled by TeacherSearchSelect)
  const [formDepsState, setFormDepsState] = useState<{
    key: string
    structure: AcademicStructure | null
    slots: ScheduleSlotItem[]
    loading: boolean
    errors: string[]
  }>({
    key: '',
    structure: null,
    slots: [],
    loading: false,
    errors: [],
  })

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const searchForm = useForm<SearchOnlyFormValues>({
    resolver: zodResolver(teachingSearchFormSchema),
    defaultValues: { search: filters.search },
  })

  useEffect(() => {
    searchForm.reset({ search: filters.search })
  }, [filters.search, searchForm])

  const scheduleForm = useForm<CreateScheduleFormValues>({
    resolver: zodResolver(createScheduleFormSchema),
    defaultValues: {
      dormitoryId: '',
      classId: '',
      subjectId: '',
      teacherId: '',
      slotId: '',
      dayOfWeek: '1',
    },
  })

  const formDormId =
    useWatch({ control: scheduleForm.control, name: 'dormitoryId' }) ?? ''
  const formClassId =
    useWatch({ control: scheduleForm.control, name: 'classId' }) ?? ''
  const formSubjectId =
    useWatch({ control: scheduleForm.control, name: 'subjectId' }) ?? ''
  const formTeacherId =
    useWatch({ control: scheduleForm.control, name: 'teacherId' }) ?? ''
  const formSlotId =
    useWatch({ control: scheduleForm.control, name: 'slotId' }) ?? ''
  const formDayOfWeek =
    useWatch({ control: scheduleForm.control, name: 'dayOfWeek' }) ?? '1'

  const formDormName = useMemo(() => {
    if (!formDormId) return undefined
    return (
      manageableDormitories.find((d) => d.id === formDormId)?.name ??
      (replacesSchedule?.dormitoryId === formDormId
        ? replacesSchedule.dormitoryName
        : undefined)
    )
  }, [formDormId, manageableDormitories, replacesSchedule])

  // Sync loading snapshots during render instead of synchronously inside effects
  const wantedFilterClassesDorm =
    draftDormId && canViewDormitoryStructure ? draftDormId : ''
  if (filterClassesState.dormId !== wantedFilterClassesDorm) {
    setFilterClassesState({
      dormId: wantedFilterClassesDorm,
      items: [],
      loading: Boolean(wantedFilterClassesDorm),
    })
  }

  const shouldLoadFormDeps =
    showForm &&
    Boolean(formDormId) &&
    (allowFetchStructure || allowFetchSlots)
  const wantedFormDepsKey = shouldLoadFormDeps
    ? `${formDormId}::${allowFetchStructure ? '1' : '0'}::${allowFetchSlots ? '1' : '0'}::${depsReloadTick}`
    : ''
  if (formDepsState.key !== wantedFormDepsKey) {
    setFormDepsState({
      key: wantedFormDepsKey,
      structure: null,
      slots: [],
      loading: Boolean(wantedFormDepsKey),
      errors: [],
    })
  }

  const filterClasses = filterClassesState.items
  const loadingFilterClasses = filterClassesState.loading
  const formStructure = formDepsState.structure
  const formSlots = formDepsState.slots
  const formDepsLoading = formDepsState.loading
  const formDepsErrors = formDepsState.errors

  // Load filter classes when draftDormId changes
  useEffect(() => {
    if (!wantedFilterClassesDorm) {
      return
    }
    const controller = new AbortController()
    void fetchDormitoryStructure(wantedFilterClassesDorm, controller.signal)
      .then((res) => {
        if (controller.signal.aborted) return
        const classes = res.data.tracks.flatMap((t) =>
          t.classes.map((c) => ({ id: c.id, name: c.name, active: c.active })),
        )
        setFilterClassesState({
          dormId: wantedFilterClassesDorm,
          items: classes,
          loading: false,
        })
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setFilterClassesState({
            dormId: wantedFilterClassesDorm,
            items: [],
            loading: false,
          })
        }
      })
    return () => controller.abort()
  }, [wantedFilterClassesDorm])

  // Load form structure & all dormitory slots independently when formDormId changes
  useEffect(() => {
    if (!wantedFormDepsKey || !formDormId) {
      return
    }
    const controller = new AbortController()

    const structurePromise = allowFetchStructure
      ? fetchDormitoryStructure(formDormId, controller.signal)
      : Promise.resolve(null)
    const slotsPromise = allowFetchSlots
      ? fetchAllDormitorySlots(formDormId, formDormName, controller.signal)
      : Promise.resolve(null)

    void Promise.allSettled([structurePromise, slotsPromise]).then(
      ([structureResult, slotsResult]) => {
        if (controller.signal.aborted) return

        const errors: string[] = []
        let unauthenticated = false

        let structure: AcademicStructure | null = null
        if (structureResult.status === 'fulfilled') {
          structure = structureResult.value?.data ?? null
        } else {
          const err = structureResult.reason as unknown
          if (err instanceof ApiClientError) {
            if (err.status === 401) {
              unauthenticated = true
            } else {
              errors.push(
                `Struktur kelas & mapel gagal dimuat (${err.code}): ${err.message}${err.requestId ? ` [ID: ${err.requestId}]` : ''}`,
              )
            }
          } else if (!(err instanceof DOMException && err.name === 'AbortError')) {
            errors.push('Struktur kelas & mapel asrama gagal dimuat.')
          }
        }

        let slots: ScheduleSlotItem[] = []
        if (slotsResult.status === 'fulfilled') {
          slots = slotsResult.value ?? []
        } else {
          const err = slotsResult.reason as unknown
          if (err instanceof ApiClientError) {
            if (err.status === 401) {
              unauthenticated = true
            } else {
              errors.push(
                `Daftar slot waktu gagal dimuat (${err.code}): ${err.message}${err.requestId ? ` [ID: ${err.requestId}]` : ''}`,
              )
            }
          } else if (!(err instanceof DOMException && err.name === 'AbortError')) {
            errors.push('Daftar slot waktu asrama gagal dimuat.')
          }
        }

        if (unauthenticated) {
          onUnauthenticated()
          return
        }

        setFormDepsState({
          key: wantedFormDepsKey,
          structure,
          slots,
          loading: false,
          errors,
        })
      },
    )

    return () => controller.abort()
  }, [
    wantedFormDepsKey,
    formDormId,
    formDormName,
    allowFetchStructure,
    allowFetchSlots,
    onUnauthenticated,
  ])

  const activeClassOptions = useMemo<ActiveClassOption[]>(() => {
    if (!formStructure) return []
    return formStructure.tracks.flatMap((track) =>
      track.classes
        .filter((cls) => cls.active === true)
        .map((cls) => ({
          id: cls.id,
          name: cls.name,
          trackName: track.name,
          subjects: track.subjects,
        })),
    )
  }, [formStructure])

  const selectedClassOption = useMemo(
    () => activeClassOptions.find((cls) => cls.id === formClassId) ?? null,
    [activeClassOptions, formClassId],
  )

  const availableSubjects = useMemo(
    () => selectedClassOption?.subjects ?? [],
    [selectedClassOption],
  )

  const openCreateForm = () => {
    setFeedback(null)
    setClosingSchedule(null)
    setPendingConflicts(null)
    setReplacesSchedule(null)
    scheduleForm.reset({
      dormitoryId: filters.dormitoryId || '',
      classId: '',
      subjectId: '',
      teacherId: '',
      slotId: '',
      dayOfWeek: '1',
    })
    setShowForm(true)
  }

  const openReplaceForm = (item: ScheduleItem) => {
    setFeedback(null)
    setClosingSchedule(null)
    setPendingConflicts(null)
    setReplacesSchedule(item)
    scheduleForm.reset({
      dormitoryId: item.dormitoryId,
      classId: item.classId,
      subjectId: item.subjectId,
      teacherId: item.teacherId,
      slotId: item.slotId,
      dayOfWeek: String(item.dayOfWeek),
    })
    setShowForm(true)
  }

  const submitSchedule = async (
    values: CreateScheduleFormValues,
    replaces: ScheduleItem | null,
    confirmedConflictIds?: string[],
  ) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const outcome = await createSchedule(
        {
          classId: values.classId,
          subjectId: values.subjectId,
          teacherId: values.teacherId,
          slotId: values.slotId,
          dayOfWeek: Number.parseInt(values.dayOfWeek, 10),
          ...(replaces ? { replacesScheduleId: replaces.id } : {}),
          ...(confirmedConflictIds && confirmedConflictIds.length > 0
            ? { confirmedConflictIds }
            : {}),
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return

      if (outcome.kind === 'conflicts') {
        setPendingConflicts({
          values,
          replacesSchedule: replaces,
          conflicts: outcome.conflicts,
          requestId: outcome.requestId || null,
        })
        return
      }

      setPendingConflicts(null)
      setShowForm(false)
      setReplacesSchedule(null)
      setFeedback({
        kind: 'success',
        title: replaces
          ? 'Jadwal Berhasil Diganti'
          : 'Jadwal Baru Berhasil Disimpan',
        message: replaces
          ? `Jadwal lama telah diganti dengan jadwal baru ber-ID ${outcome.id}.`
          : `Jadwal pelajaran baru berhasil dibuat dengan ID ${outcome.id}.`,
        requestId: outcome.requestId || null,
      })
      await onRetry()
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
          // Never auto-confirm on 409; clear pending conflicts and reload
          setPendingConflicts(null)
          setFeedback({
            kind: 'warning',
            title: 'Penyimpanan Jadwal Ditolak — Perlu Tinjau Ulang',
            message: `${error.message} Daftar bentrok atau kondisi jadwal telah berubah. Daftar jadwal dimuat ulang; periksa kembali sebelum mengajukan ulang.`,
            code: error.code,
            requestId: error.requestId,
          })
          await onRetry()
          return
        }
        if (isUncertainMutationError(error.status, error.code)) {
          setPendingConflicts(null)
          setFeedback({
            kind: 'warning',
            title: 'Status Penyimpanan Jadwal Belum Pasti',
            message: `${error.message} Server mungkin sudah menyimpan jadwal ini. Muat ulang dan periksa daftar jadwal terlebih dahulu sebelum mencoba lagi.`,
            code: error.code,
            requestId: error.requestId,
          })
        } else {
          setFeedback({
            kind: 'error',
            title: replaces
              ? 'Gagal Mengganti Jadwal'
              : 'Gagal Menyimpan Jadwal',
            message: error.message,
            code: error.code,
            requestId: error.requestId,
          })
        }
      } else {
        setPendingConflicts(null)
        setFeedback({
          kind: 'warning',
          title: 'Status Penyimpanan Jadwal Belum Pasti',
          message:
            'Koneksi terputus saat menyimpan jadwal. Periksa daftar jadwal terbaru terlebih dahulu sebelum mencoba lagi.',
          code: 'NETWORK_ERROR',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsMutating(false)
    }
  }

  const handleCloseSchedule = async () => {
    if (isMutating || !closingSchedule) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await closeSchedule(
        closingSchedule.id,
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      const label = `${closingSchedule.subjectName} — ${closingSchedule.className} (${formatDayOfWeek(closingSchedule.dayOfWeek)}, Slot #${closingSchedule.slotNumber})`
      setClosingSchedule(null)
      setFeedback({
        kind: 'success',
        title: 'Jadwal Berhasil Diakhiri',
        message: `Jadwal ${label} telah diakhiri dan tersimpan sebagai riwayat nonaktif.`,
        requestId: response.meta.requestId || null,
      })
      await onRetry()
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
        setFeedback({
          kind: isUncertainMutationError(error.status, error.code)
            ? 'warning'
            : 'error',
          title: isUncertainMutationError(error.status, error.code)
            ? 'Status Pengakhiran Jadwal Belum Pasti'
            : 'Gagal Mengakhiri Jadwal',
          message: isUncertainMutationError(error.status, error.code)
            ? `${error.message} Periksa daftar jadwal sebelum mencoba lagi.`
            : error.message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'warning',
          title: 'Status Pengakhiran Jadwal Belum Pasti',
          message:
            'Koneksi terputus saat mengakhiri jadwal. Periksa daftar jadwal sebelum mencoba lagi.',
          code: 'NETWORK_ERROR',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsMutating(false)
    }
  }

  // Labels for Selects
  const filterDormLabel = useMemo(() => {
    if (!draftDormId) return 'Semua asrama'
    const found = manageableDormitories.find((d) => d.id === draftDormId)
    return found ? `${found.name} (${found.groupScope})` : 'Asrama terpilih'
  }, [draftDormId, manageableDormitories])

  const filterClassLabel = useMemo(() => {
    if (!draftDormId) return 'Pilih asrama terlebih dahulu'
    if (loadingFilterClasses) return 'Memuat kelas…'
    if (!draftClassId) return 'Semua kelas'
    const found = filterClasses.find((c) => c.id === draftClassId)
    return found ? found.name : 'Kelas terpilih'
  }, [draftDormId, draftClassId, filterClasses, loadingFilterClasses])

  const filterActiveLabel =
    draftActive === 'true'
      ? 'Aktif (active=true)'
      : draftActive === 'false'
        ? 'Nonaktif (active=false)'
        : 'Semua status'

  const formDormLabel = useMemo(() => {
    if (!formDormId) return 'Pilih asrama…'
    const found = manageableDormitories.find((d) => d.id === formDormId)
    return found
      ? `${found.name} (${found.groupScope})`
      : (replacesSchedule?.dormitoryName ?? 'Asrama terpilih')
  }, [formDormId, manageableDormitories, replacesSchedule])

  const formClassLabel = useMemo(() => {
    if (!allowFetchStructure) return 'Perlu izin dormitory:view'
    if (!formDormId) return 'Pilih asrama dulu'
    if (formDepsLoading) return 'Memuat kelas aktif…'
    if (!formClassId) return 'Pilih kelas aktif…'
    const found = activeClassOptions.find((c) => c.id === formClassId)
    return found
      ? `${found.name} (${found.trackName})`
      : (replacesSchedule?.className ?? 'Pilih kelas aktif…')
  }, [
    allowFetchStructure,
    formDormId,
    formDepsLoading,
    formClassId,
    activeClassOptions,
    replacesSchedule,
  ])

  const formSubjectLabel = useMemo(() => {
    if (!allowFetchStructure) return 'Perlu izin dormitory:view'
    if (!formClassId) return 'Pilih kelas dulu'
    if (!formSubjectId) return 'Pilih mata pelajaran…'
    const found = availableSubjects.find((s) => s.id === formSubjectId)
    return found
      ? found.name
      : (replacesSchedule?.subjectName ?? 'Pilih mata pelajaran…')
  }, [
    allowFetchStructure,
    formClassId,
    formSubjectId,
    availableSubjects,
    replacesSchedule,
  ])

  const formSlotLabel = useMemo(() => {
    if (!allowFetchSlots) return 'Perlu izin dormitory.schedule:view'
    if (!formDormId) return 'Pilih asrama dulu'
    if (formDepsLoading) return 'Memuat slot…'
    if (!formSlotId) return 'Pilih slot waktu…'
    const found = formSlots.find((s) => s.id === formSlotId)
    return found
      ? `Slot #${found.slotNumber} (${found.startTime} – ${found.endTime} WIB)`
      : replacesSchedule
        ? `Slot #${replacesSchedule.slotNumber} (${replacesSchedule.startTime} – ${replacesSchedule.endTime} WIB)`
        : 'Pilih slot waktu…'
  }, [
    allowFetchSlots,
    formDormId,
    formDepsLoading,
    formSlotId,
    formSlots,
    replacesSchedule,
  ])

  const formDayLabel = useMemo(() => {
    const num = Number.parseInt(formDayOfWeek, 10)
    return Number.isInteger(num)
      ? `${num} — ${formatDayOfWeek(num)}`
      : 'Pilih hari…'
  }, [formDayOfWeek])

  const hasActiveFilters = Boolean(
    filters.search ||
      filters.dormitoryId ||
      filters.teacherId ||
      filters.classId ||
      filters.active,
  )

  return (
    <div className="space-y-4">
      <Alert className="border-sky-500/30 bg-sky-500/5 text-foreground">
        <Info aria-hidden="true" className="text-sky-600" />
        <AlertTitle>Konvensi Hari, Zona Waktu, dan Status Aktif</AlertTitle>
        <AlertDescription className="space-y-1">
          <p>
            Hari pelajaran menggunakan <strong>0 = Ahad sampai 6 = Sabtu</strong>.
            Data jadwal legacy memiliki basis waktu <code>LEGACY_UTC</code>{' '}
            (akhiran <code>Z</code>), sedangkan jadwal baru menggunakan{' '}
            <code>ASIA_JAKARTA</code> (WIB).
          </p>
          <p>
            Status <strong>Aktif</strong> (<code>active=true</code>) hanya
            menandakan jadwal belum diakhiri, <strong>bukan jaminan</strong>{' '}
            bahwa jadwal legacy tersebut berlaku pada tanggal hari ini.
          </p>
        </AlertDescription>
      </Alert>

      <TeachingFeedbackAlert feedback={feedback} />

      <Card>
        <CardHeader className="border-b border-border/70">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <CalendarDays
                aria-hidden="true"
                size={16}
                className="text-primary"
              />
              Daftar Jadwal Pelajaran
            </CardTitle>
            <CardDescription>
              {status === 'ready'
                ? `${pagination.total} jadwal ditemukan dalam cakupan akses Anda`
                : 'Memuat daftar jadwal pelajaran'}
            </CardDescription>
          </div>
          <CardAction className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Format tampilan waktu jadwal legacy"
              className="inline-flex rounded-md border border-border bg-muted/40 p-0.5"
            >
              <Button
                type="button"
                size="xs"
                variant={displayZone === 'WIB' ? 'secondary' : 'ghost'}
                onClick={() => setDisplayZone('WIB')}
              >
                WIB
              </Button>
              <Button
                type="button"
                size="xs"
                variant={displayZone === 'UTC' ? 'secondary' : 'ghost'}
                onClick={() => setDisplayZone('UTC')}
              >
                UTC Asli (Z)
              </Button>
            </div>
            {canCreateSchedule && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  if (showForm && !replacesSchedule) {
                    setShowForm(false)
                    setPendingConflicts(null)
                  } else {
                    openCreateForm()
                  }
                }}
              >
                {showForm && !replacesSchedule ? (
                  <>
                    <X aria-hidden="true" size={14} />
                    Tutup Form
                  </>
                ) : (
                  <>
                    <Plus aria-hidden="true" size={14} />
                    Tambah Jadwal
                  </>
                )}
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={status === 'loading' || isMutating}
              onClick={() => void onRetry()}
            >
              <RefreshCw
                aria-hidden="true"
                size={14}
                className={status === 'loading' ? 'animate-spin' : undefined}
              />
              Muat Ulang
            </Button>
          </CardAction>
        </CardHeader>

        <CardContent className="space-y-4">
          {(canCreateSchedule || canEditSchedule) &&
            hasMissingFormReadPermissions && (
              <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100">
                <ShieldAlert aria-hidden="true" className="text-amber-600" />
                <AlertTitle>
                  Izin Baca Pendukung Formulir Jadwal Belum Lengkap
                </AlertTitle>
                <AlertDescription className="space-y-1.5">
                  <p>
                    Akun Anda memiliki izin mutasi jadwal, tetapi formulir
                    tambah/ganti jadwal tidak dapat memuat seluruh pilihannya
                    karena izin baca berikut belum tersedia:
                  </p>
                  <ul className="list-disc space-y-0.5 pl-4 text-xs">
                    {missingFormReadRequirements.map((req) => (
                      <li key={req.permission}>
                        <code>{req.permission}</code> — {req.description}
                      </li>
                    ))}
                  </ul>
                  <p className="text-xs opacity-90">
                    Hubungi administrator akses untuk melengkapi izin baca
                    tersebut. Pembatasan akses di backend tetap berlaku penuh.
                  </p>
                </AlertDescription>
              </Alert>
            )}

          {showForm && (canCreateSchedule || canEditSchedule) && (
            <form
              onSubmit={(e) =>
                void scheduleForm.handleSubmit((values) =>
                  submitSchedule(values, replacesSchedule),
                )(e)
              }
              noValidate
              className="space-y-4 rounded-xl border border-primary/35 bg-muted/20 p-4"
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">
                    {replacesSchedule
                      ? `Ganti Jadwal: ${replacesSchedule.subjectName} — ${replacesSchedule.className}`
                      : 'Tambah Jadwal Pelajaran Baru'}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    {replacesSchedule
                      ? `Menggantikan jadwal lama ID ${replacesSchedule.id} (${formatDayOfWeek(replacesSchedule.dayOfWeek)}, Slot #${replacesSchedule.slotNumber}). Bila bentrok dengan jadwal aktif lain, server akan menampilkan daftar bentrok untuk dikonfirmasi.`
                      : 'Pilih asrama, kelas aktif, mata pelajaran pada fan kelas tersebut, pengajar aktif, slot waktu, dan hari (0 = Ahad sampai 6 = Sabtu).'}
                  </p>
                </div>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Tutup form jadwal"
                  disabled={isMutating}
                  onClick={() => {
                    setShowForm(false)
                    setReplacesSchedule(null)
                    setPendingConflicts(null)
                  }}
                >
                  <X aria-hidden="true" size={14} />
                </Button>
              </div>

              {formDepsErrors.length > 0 && (
                <Alert variant="destructive">
                  <AlertCircle aria-hidden="true" />
                  <AlertTitle>Gagal Memuat Sebagian Pilihan Asrama</AlertTitle>
                  <AlertDescription className="space-y-2">
                    <ul className="list-disc space-y-0.5 pl-4 text-xs">
                      {formDepsErrors.map((err) => (
                        <li key={err}>{err}</li>
                      ))}
                    </ul>
                    <Button
                      type="button"
                      size="xs"
                      variant="outline"
                      onClick={() => setDepsReloadTick((prev) => prev + 1)}
                    >
                      <RefreshCw aria-hidden="true" size={12} />
                      Coba Muat Ulang Pilihan
                    </Button>
                  </AlertDescription>
                </Alert>
              )}

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="schedule-form-dormitory">Asrama</Label>
                  <Select
                    value={formDormId || NONE_VALUE}
                    onValueChange={(val) => {
                      const next = !val || val === NONE_VALUE ? '' : val
                      setPendingConflicts(null)
                      scheduleForm.setValue('dormitoryId', next, {
                        shouldValidate: true,
                      })
                      scheduleForm.setValue('classId', '')
                      scheduleForm.setValue('subjectId', '')
                      scheduleForm.setValue('teacherId', '')
                      scheduleForm.setValue('slotId', '')
                    }}
                    disabled={isMutating || Boolean(replacesSchedule)}
                  >
                    <SelectTrigger
                      id="schedule-form-dormitory"
                      className="w-full bg-background"
                    >
                      <SelectValue>{formDormLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_VALUE}>Pilih asrama…</SelectItem>
                      {manageableDormitories.map((dorm) => (
                        <SelectItem key={dorm.id} value={dorm.id}>
                          {dorm.name} ({dorm.groupScope})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {scheduleForm.formState.errors.dormitoryId?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {scheduleForm.formState.errors.dormitoryId.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="schedule-form-class">Kelas Aktif</Label>
                  <Select
                    value={formClassId || NONE_VALUE}
                    onValueChange={(val) => {
                      const next = !val || val === NONE_VALUE ? '' : val
                      setPendingConflicts(null)
                      scheduleForm.setValue('classId', next, {
                        shouldValidate: true,
                      })
                      scheduleForm.setValue('subjectId', '')
                    }}
                    disabled={
                      isMutating ||
                      !formDormId ||
                      formDepsLoading ||
                      !allowFetchStructure
                    }
                  >
                    <SelectTrigger
                      id="schedule-form-class"
                      className="w-full bg-background"
                    >
                      <SelectValue>{formClassLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_VALUE}>
                        {activeClassOptions.length === 0
                          ? 'Tidak ada kelas aktif'
                          : 'Pilih kelas aktif…'}
                      </SelectItem>
                      {activeClassOptions.map((cls) => (
                        <SelectItem key={cls.id} value={cls.id}>
                          {cls.name} ({cls.trackName})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {scheduleForm.formState.errors.classId?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {scheduleForm.formState.errors.classId.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="schedule-form-subject">Mata Pelajaran</Label>
                  <Select
                    value={formSubjectId || NONE_VALUE}
                    onValueChange={(val) => {
                      setPendingConflicts(null)
                      scheduleForm.setValue(
                        'subjectId',
                        !val || val === NONE_VALUE ? '' : val,
                        { shouldValidate: true },
                      )
                    }}
                    disabled={
                      isMutating ||
                      !formClassId ||
                      formDepsLoading ||
                      !allowFetchStructure
                    }
                  >
                    <SelectTrigger
                      id="schedule-form-subject"
                      className="w-full bg-background"
                    >
                      <SelectValue>{formSubjectLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_VALUE}>
                        {availableSubjects.length === 0
                          ? 'Belum ada mapel pada fan kelas ini'
                          : 'Pilih mata pelajaran…'}
                      </SelectItem>
                      {availableSubjects.map((sub) => (
                        <SelectItem key={sub.id} value={sub.id}>
                          {sub.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {scheduleForm.formState.errors.subjectId?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {scheduleForm.formState.errors.subjectId.message}
                    </p>
                  )}
                </div>

                <TeacherSearchSelect
                  id="schedule-form-teacher"
                  label="Pengajar Aktif"
                  value={formTeacherId}
                  selectedLabelFallback={replacesSchedule?.teacherName}
                  dormitoryId={formDormId || undefined}
                  activeOnly
                  enabled={Boolean(formDormId) && allowFetchTeachers}
                  placeholder={
                    !allowFetchTeachers
                      ? 'Perlu izin membaca pengajar'
                      : !formDormId
                        ? 'Pilih asrama dulu'
                        : 'Pilih pengajar aktif…'
                  }
                  emptyLabel="Belum ada pengajar aktif di asrama ini"
                  disabled={
                    isMutating ||
                    !formDormId ||
                    !allowFetchTeachers ||
                    hasMissingFormReadPermissions
                  }
                  errorMessage={
                    scheduleForm.formState.errors.teacherId?.message
                  }
                  onChange={(nextId) => {
                    setPendingConflicts(null)
                    scheduleForm.setValue('teacherId', nextId, {
                      shouldValidate: true,
                    })
                  }}
                  onUnauthenticated={onUnauthenticated}
                />

                <div className="space-y-1.5">
                  <Label htmlFor="schedule-form-slot">Slot Waktu (WIB)</Label>
                  <Select
                    value={formSlotId || NONE_VALUE}
                    onValueChange={(val) => {
                      setPendingConflicts(null)
                      scheduleForm.setValue(
                        'slotId',
                        !val || val === NONE_VALUE ? '' : val,
                        { shouldValidate: true },
                      )
                    }}
                    disabled={
                      isMutating ||
                      !formDormId ||
                      formDepsLoading ||
                      !allowFetchSlots
                    }
                  >
                    <SelectTrigger
                      id="schedule-form-slot"
                      className="w-full bg-background"
                    >
                      <SelectValue>{formSlotLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={NONE_VALUE}>
                        {formSlots.length === 0
                          ? 'Belum ada slot aktif di asrama ini'
                          : 'Pilih slot waktu…'}
                      </SelectItem>
                      {formSlots.map((slot) => (
                        <SelectItem key={slot.id} value={slot.id}>
                          Slot #{slot.slotNumber} ({slot.startTime} –{' '}
                          {slot.endTime} WIB)
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {scheduleForm.formState.errors.slotId?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {scheduleForm.formState.errors.slotId.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="schedule-form-day">
                    Hari (0 = Ahad – 6 = Sabtu)
                  </Label>
                  <Select
                    value={formDayOfWeek}
                    onValueChange={(val) => {
                      if (val) {
                        setPendingConflicts(null)
                        scheduleForm.setValue('dayOfWeek', val, {
                          shouldValidate: true,
                        })
                      }
                    }}
                    disabled={isMutating}
                  >
                    <SelectTrigger
                      id="schedule-form-day"
                      className="w-full bg-background"
                    >
                      <SelectValue>{formDayLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {DAY_OF_WEEK_OPTIONS.map((day) => (
                        <SelectItem key={day} value={String(day)}>
                          {day} — {formatDayOfWeek(day)}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {scheduleForm.formState.errors.dayOfWeek?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {scheduleForm.formState.errors.dayOfWeek.message}
                    </p>
                  )}
                </div>
              </div>

              {pendingConflicts && (
                <ScheduleConflictsBox
                  title="Bentrok Jadwal Terdeteksi"
                  description={`Jadwal yang diajukan bertabrakan dengan ${pendingConflicts.conflicts.length} jadwal aktif berikut. Jika Anda mengonfirmasi, jadwal bentrok di bawah akan dinonaktifkan dan jadwal baru akan disimpan.`}
                  conflicts={pendingConflicts.conflicts}
                  requestId={pendingConflicts.requestId}
                  confirmLabel="Konfirmasi & Simpan Jadwal"
                  isSubmitting={isMutating}
                  onCancel={() => setPendingConflicts(null)}
                  onConfirm={() =>
                    void submitSchedule(
                      pendingConflicts.values,
                      pendingConflicts.replacesSchedule,
                      pendingConflicts.conflicts.map((c) => c.id),
                    )
                  }
                />
              )}

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isMutating}
                  onClick={() => {
                    setShowForm(false)
                    setReplacesSchedule(null)
                    setPendingConflicts(null)
                  }}
                >
                  Batal
                </Button>
                <Button
                  type="submit"
                  size="sm"
                  disabled={
                    isMutating ||
                    formDepsLoading ||
                    hasMissingFormReadPermissions ||
                    formDepsErrors.length > 0
                  }
                >
                  {isMutating ? (
                    <>
                      <Loader2
                        aria-hidden="true"
                        size={14}
                        className="animate-spin"
                      />
                      Memeriksa &amp; Menyimpan…
                    </>
                  ) : replacesSchedule ? (
                    'Simpan Penggantian Jadwal'
                  ) : (
                    'Simpan Jadwal'
                  )}
                </Button>
              </div>
            </form>
          )}

          {closingSchedule && canCloseSchedule && (
            <div
              role="alert"
              className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-amber-950 dark:text-amber-100"
            >
              <p className="text-xs leading-relaxed">
                Akhiri jadwal{' '}
                <strong>
                  {closingSchedule.subjectName} — {closingSchedule.className}
                </strong>{' '}
                ({formatDayOfWeek(closingSchedule.dayOfWeek)}, Slot #
                {closingSchedule.slotNumber}, {closingSchedule.startTime} –{' '}
                {closingSchedule.endTime} WIB, pengajar{' '}
                {closingSchedule.teacherName})? Jadwal akan disimpan sebagai
                riwayat nonaktif.
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={isMutating}
                  onClick={() => setClosingSchedule(null)}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="destructive"
                  disabled={isMutating}
                  onClick={() => void handleCloseSchedule()}
                >
                  {isMutating ? (
                    <>
                      <Loader2
                        aria-hidden="true"
                        size={12}
                        className="animate-spin"
                      />
                      Mengakhiri…
                    </>
                  ) : (
                    'Ya, Akhiri Jadwal'
                  )}
                </Button>
              </div>
            </div>
          )}

          {/* Filter Bar */}
          <form
            onSubmit={(e) =>
              void searchForm.handleSubmit((values) =>
                onApplyFilters({
                  search: values.search,
                  dormitoryId: draftDormId,
                  teacherId: draftTeacherId,
                  classId: draftClassId,
                  active: draftActive,
                }),
              )(e)
            }
            noValidate
            className="space-y-3 rounded-xl border border-border/70 bg-muted/20 p-3.5"
          >
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="space-y-1.5">
                <Label htmlFor="schedule-search-input">Pencarian</Label>
                <div className="relative">
                  <Search
                    aria-hidden="true"
                    size={15}
                    className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    id="schedule-search-input"
                    type="search"
                    placeholder="Mapel, kelas, pengajar…"
                    className="bg-background pl-9"
                    {...searchForm.register('search')}
                  />
                </div>
                {searchForm.formState.errors.search?.message && (
                  <p className="text-xs font-medium text-destructive">
                    {searchForm.formState.errors.search.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="schedule-filter-dormitory">Asrama</Label>
                <Select
                  value={draftDormId || ALL_VALUE}
                  onValueChange={(val) => {
                    const next = !val || val === ALL_VALUE ? '' : val
                    setDraftDormId(next)
                    setDraftClassId('')
                  }}
                >
                  <SelectTrigger
                    id="schedule-filter-dormitory"
                    className="w-full bg-background"
                  >
                    <SelectValue>{filterDormLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_VALUE}>Semua asrama</SelectItem>
                    {manageableDormitories.map((dorm) => (
                      <SelectItem key={dorm.id} value={dorm.id}>
                        {dorm.name} ({dorm.groupScope})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {canViewDormitoryStructure && (
                <div className="space-y-1.5">
                  <Label htmlFor="schedule-filter-class">Kelas</Label>
                  <Select
                    value={draftClassId || ALL_VALUE}
                    onValueChange={(val) =>
                      setDraftClassId(!val || val === ALL_VALUE ? '' : val)
                    }
                    disabled={!draftDormId || loadingFilterClasses}
                  >
                    <SelectTrigger
                      id="schedule-filter-class"
                      className="w-full bg-background"
                    >
                      <SelectValue>{filterClassLabel}</SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value={ALL_VALUE}>Semua kelas</SelectItem>
                      {filterClasses.map((cls) => (
                        <SelectItem key={cls.id} value={cls.id}>
                          {cls.name}
                          {cls.active === false ? ' (Nonaktif)' : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}

              {canViewTeachers && (
                <TeacherSearchSelect
                  id="schedule-filter-teacher"
                  label="Pengajar"
                  value={draftTeacherId}
                  allowAll
                  allLabel="Semua pengajar"
                  enabled={canViewTeachers}
                  onChange={(nextId) => setDraftTeacherId(nextId)}
                  onUnauthenticated={onUnauthenticated}
                />
              )}

              <div className="space-y-1.5">
                <Label htmlFor="schedule-filter-active">Status</Label>
                <Select
                  value={draftActive || ALL_VALUE}
                  onValueChange={(val) =>
                    setDraftActive(
                      val === 'true' || val === 'false' ? val : '',
                    )
                  }
                >
                  <SelectTrigger
                    id="schedule-filter-active"
                    className="w-full bg-background"
                  >
                    <SelectValue>{filterActiveLabel}</SelectValue>
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_VALUE}>Semua status</SelectItem>
                    <SelectItem value="true">Aktif (active=true)</SelectItem>
                    <SelectItem value="false">
                      Nonaktif (active=false)
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              {hasActiveFilters && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onResetFilters}
                >
                  <RotateCcw aria-hidden="true" size={14} />
                  Reset Filter
                </Button>
              )}
              <Button type="submit" size="sm" variant="secondary">
                <Search aria-hidden="true" size={14} />
                Terapkan Filter
              </Button>
            </div>
          </form>

          {status === 'loading' ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" size={16} className="animate-spin" />
              Memuat daftar jadwal pelajaran…
            </div>
          ) : status === 'forbidden' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>
                Akses Jadwal Ditolak{errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {errorMessage ??
                    'Akun Anda tidak memiliki izin melihat jadwal pelajaran.'}
                </p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          ) : status === 'error' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>
                Gagal Memuat Jadwal{errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription className="space-y-2">
                <p>{errorMessage ?? 'Terjadi gangguan saat memuat jadwal.'}</p>
                {requestId && (
                  <p className="font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => void onRetry()}
                >
                  Coba Lagi
                </Button>
              </AlertDescription>
            </Alert>
          ) : schedules.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center">
              <p className="text-sm font-medium text-foreground">
                {hasActiveFilters
                  ? 'Tidak ada jadwal yang cocok dengan filter'
                  : 'Belum ada jadwal pelajaran terdaftar'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {hasActiveFilters
                  ? 'Ubah filter pencarian atau reset untuk menampilkan semua jadwal.'
                  : 'Tambahkan jadwal pelajaran baru setelah slot waktu dan pengajar tersedia.'}
              </p>
            </div>
          ) : (
            <ul className="space-y-3">
              {schedules.map((item) => {
                const validFromInfo = formatScheduleTimestamp(
                  item.validFrom,
                  item.timeBasis,
                  displayZone,
                )
                const validToInfo = formatScheduleTimestamp(
                  item.validTo,
                  item.timeBasis,
                  displayZone,
                )

                return (
                  <li
                    key={item.id}
                    className={`rounded-xl border p-4 ${
                      item.invalidInterval
                        ? 'border-amber-500/50 bg-amber-500/5'
                        : 'border-border/80 bg-card'
                    }`}
                  >
                    <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <Badge variant="outline" className="font-semibold">
                            {formatDayOfWeek(item.dayOfWeek)} ({item.dayOfWeek})
                          </Badge>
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
                          {item.active ? (
                            <Badge
                              variant="outline"
                              className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                            >
                              Aktif
                            </Badge>
                          ) : (
                            <Badge variant="secondary">Nonaktif</Badge>
                          )}
                          <Badge
                            variant="outline"
                            className={
                              item.timeBasis === 'LEGACY_UTC'
                                ? 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'
                                : 'border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200'
                            }
                          >
                            {item.timeBasis}
                          </Badge>
                          {item.invalidInterval && (
                            <Badge variant="destructive" className="gap-1">
                              <AlertTriangle aria-hidden="true" size={11} />
                              Interval Terbalik
                            </Badge>
                          )}
                        </div>

                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <h3 className="text-sm font-semibold text-foreground">
                            {item.subjectName}
                          </h3>
                          <span className="text-xs text-muted-foreground">
                            · Kelas{' '}
                            <strong className="text-foreground">
                              {item.className}
                            </strong>
                          </span>
                          <span className="text-xs text-muted-foreground">
                            · {item.dormitoryName}
                          </span>
                          {groupBadge(item.groupScope)}
                        </div>

                        <p className="text-xs text-muted-foreground">
                          Pengajar:{' '}
                          {canViewTeachers ? (
                            <Link
                              to={`/teaching/teachers/${item.teacherId}`}
                              className="font-medium text-primary underline-offset-2 hover:underline"
                            >
                              {item.teacherName}
                            </Link>
                          ) : (
                            <span className="font-medium text-foreground">
                              {item.teacherName}
                            </span>
                          )}
                        </p>

                        <div className="space-y-0.5 pt-1 text-[11px] text-muted-foreground">
                          <p>
                            Masa berlaku ({validFromInfo.basisLabel}):{' '}
                            <span className="font-medium text-foreground">
                              {validFromInfo.display}
                            </span>{' '}
                            —{' '}
                            <span className="font-medium text-foreground">
                              {validToInfo.display}
                            </span>
                          </p>
                          {item.timeBasis === 'LEGACY_UTC' && (
                            <p className="font-mono text-[11px]">
                              Sumber UTC (Z): {validFromInfo.rawUtc ?? '—'} s.d.{' '}
                              {validToInfo.rawUtc ?? '—'}
                            </p>
                          )}
                          {(item.effectiveFrom ||
                            item.endedAt ||
                            item.sourceScheduleId) && (
                            <div className="flex flex-wrap gap-x-3 gap-y-0.5">
                              {item.effectiveFrom && (
                                <span>
                                  Efektif mulai:{' '}
                                  {formatIsoUtcToJakarta(item.effectiveFrom)}
                                </span>
                              )}
                              {item.endedAt && (
                                <span>
                                  Diakhiri: {formatIsoUtcToJakarta(item.endedAt)}
                                </span>
                              )}
                              {item.sourceScheduleId && (
                                <span className="font-mono">
                                  Menggantikan: {item.sourceScheduleId}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>

                      {item.active &&
                        (canViewAttendance ||
                          canEditSchedule ||
                          canCloseSchedule) && (
                          <div className="flex shrink-0 flex-wrap items-center gap-1.5">
                            {canViewAttendance && (
                              <Link
                                to={`/attendance/take/${item.id}`}
                                state={{
                                  scheduleContext: {
                                    classId: item.classId,
                                    className: item.className,
                                    dormitoryId: item.dormitoryId,
                                    dormitoryName: item.dormitoryName,
                                    subjectName: item.subjectName,
                                    teacherName: item.teacherName,
                                    slotNumber: item.slotNumber,
                                    startTime: item.startTime,
                                    endTime: item.endTime,
                                  },
                                }}
                                className={buttonVariants({
                                  size: 'xs',
                                  variant: 'default',
                                })}
                              >
                                <ClipboardCheck aria-hidden="true" size={12} />
                                Isi Absensi
                              </Link>
                            )}
                            {canEditSchedule && (
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                disabled={isMutating}
                                onClick={() => openReplaceForm(item)}
                              >
                                <Repeat2 aria-hidden="true" size={12} />
                                Ganti Jadwal
                              </Button>
                            )}
                            {canCloseSchedule && (
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                disabled={isMutating}
                                onClick={() => {
                                  setFeedback(null)
                                  setShowForm(false)
                                  setPendingConflicts(null)
                                  setClosingSchedule(item)
                                }}
                              >
                                <Archive aria-hidden="true" size={12} />
                                Akhiri
                              </Button>
                            )}
                          </div>
                        )}
                    </div>
                  </li>
                )
              })}
            </ul>
          )}
        </CardContent>

        {status === 'ready' && pagination.totalPages > 1 && (
          <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70">
            <p className="text-xs text-muted-foreground">
              Halaman {pagination.page} dari {pagination.totalPages} (total{' '}
              {pagination.total} jadwal)
            </p>
            <div className="flex items-center gap-2">
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={page <= 1}
                onClick={() => onPageChange(page - 1)}
              >
                <ChevronLeft aria-hidden="true" size={14} />
                Sebelumnya
              </Button>
              <Button
                type="button"
                size="xs"
                variant="outline"
                disabled={page >= pagination.totalPages}
                onClick={() => onPageChange(page + 1)}
              >
                Berikutnya
                <ChevronRight aria-hidden="true" size={14} />
              </Button>
            </div>
          </CardFooter>
        )}
      </Card>
    </div>
  )
}
