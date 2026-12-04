import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  Archive,
  ChevronLeft,
  ChevronRight,
  Clock,
  Edit3,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import type { AccessDormitory } from '@/features/access'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import {
  closeScheduleSlot,
  createScheduleSlot,
  updateScheduleSlot,
  type ScheduleConflict,
  type ScheduleSlotItem,
} from '../api/teaching'
import type { ScheduleSlotsListStatus } from '../hooks/use-schedule-slots-list'
import {
  createSlotFormSchema,
  isUncertainMutationError,
  teachingSearchFormSchema,
  updateSlotFormSchema,
  type CreateSlotFormValues,
  type SearchOnlyFormValues,
  type UpdateSlotFormValues,
} from '../schemas/teaching-schemas'
import { ScheduleConflictsBox } from './ScheduleConflictsBox'
import {
  TeachingFeedbackAlert,
  type TeachingMutationFeedback,
} from './TeachingFeedbackAlert'

const NONE_VALUE = '__none__'

export interface ScheduleSlotsPanelProps {
  status: ScheduleSlotsListStatus
  slots: ScheduleSlotItem[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  page: number
  search: string
  manageableDormitories: AccessDormitory[]
  canCreateSlot: boolean
  canEditSlot: boolean
  canCloseSlot: boolean
  onPageChange: (page: number) => void
  onApplySearch: (search: string) => void
  onResetSearch: () => void
  onRetry: () => Promise<void>
  onUnauthenticated: () => void
}

interface PendingSlotConflicts {
  slot: ScheduleSlotItem
  startTime: string
  endTime: string
  conflicts: ScheduleConflict[]
  requestId: string | null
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

export function ScheduleSlotsPanel({
  status,
  slots,
  pagination,
  requestId,
  errorCode,
  errorMessage,
  page,
  search,
  manageableDormitories,
  canCreateSlot,
  canEditSlot,
  canCloseSlot,
  onPageChange,
  onApplySearch,
  onResetSearch,
  onRetry,
  onUnauthenticated,
}: ScheduleSlotsPanelProps) {
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [editingSlot, setEditingSlot] = useState<ScheduleSlotItem | null>(null)
  const [closingSlot, setClosingSlot] = useState<ScheduleSlotItem | null>(null)
  const [pendingConflicts, setPendingConflicts] =
    useState<PendingSlotConflicts | null>(null)
  const [isMutating, setIsMutating] = useState(false)
  const [feedback, setFeedback] = useState<TeachingMutationFeedback | null>(
    null,
  )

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
    defaultValues: { search },
  })

  useEffect(() => {
    searchForm.reset({ search })
  }, [search, searchForm])

  const createForm = useForm<CreateSlotFormValues>({
    resolver: zodResolver(createSlotFormSchema),
    defaultValues: {
      dormitoryId: '',
      slotNumber: '1',
      startTime: '07:00',
      endTime: '08:00',
    },
  })

  const editForm = useForm<UpdateSlotFormValues>({
    resolver: zodResolver(updateSlotFormSchema),
    defaultValues: {
      startTime: '07:00',
      endTime: '08:00',
    },
  })

  const selectedCreateDormId =
    useWatch({ control: createForm.control, name: 'dormitoryId' }) ?? ''

  const selectedCreateDormLabel = useMemo(() => {
    if (!selectedCreateDormId) return 'Pilih asrama…'
    const found = manageableDormitories.find(
      (d) => d.id === selectedCreateDormId,
    )
    return found ? `${found.name} (${found.groupScope})` : 'Pilih asrama…'
  }, [manageableDormitories, selectedCreateDormId])

  const openEdit = (slot: ScheduleSlotItem) => {
    setFeedback(null)
    setShowCreateForm(false)
    setClosingSlot(null)
    setPendingConflicts(null)
    setEditingSlot(slot)
    editForm.reset({
      startTime: slot.startTime,
      endTime: slot.endTime,
    })
  }

  const handleCreate = async (values: CreateSlotFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await createScheduleSlot(
        {
          dormitoryId: values.dormitoryId,
          slotNumber: Number.parseInt(values.slotNumber.trim(), 10),
          startTime: values.startTime,
          endTime: values.endTime,
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      createForm.reset({
        dormitoryId: values.dormitoryId,
        slotNumber: String(
          Math.min(999, Number.parseInt(values.slotNumber.trim(), 10) + 1),
        ),
        startTime: values.endTime,
        endTime: '',
      })
      setShowCreateForm(false)
      setFeedback({
        kind: 'success',
        title: 'Slot Waktu Berhasil Ditambahkan',
        message: `Slot #${values.slotNumber.trim()} (${values.startTime} – ${values.endTime} WIB) berhasil disimpan dengan ID ${response.data.id}.`,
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
        if (isUncertainMutationError(error.status, error.code)) {
          setFeedback({
            kind: 'warning',
            title: 'Status Penyimpanan Slot Belum Pasti',
            message: `${error.message} Muat ulang daftar slot untuk memastikan apakah slot sudah tersimpan sebelum mencoba lagi.`,
            code: error.code,
            requestId: error.requestId,
          })
        } else {
          setFeedback({
            kind: error.status === 409 ? 'warning' : 'error',
            title:
              error.status === 409
                ? 'Slot Tidak Dapat Ditambahkan'
                : 'Gagal Menambahkan Slot Waktu',
            message: error.message,
            code: error.code,
            requestId: error.requestId,
          })
        }
      } else {
        setFeedback({
          kind: 'warning',
          title: 'Status Penyimpanan Slot Belum Pasti',
          message:
            'Koneksi terputus saat menyimpan slot waktu. Periksa daftar slot terlebih dahulu sebelum mencoba lagi.',
          code: 'NETWORK_ERROR',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsMutating(false)
    }
  }

  const submitSlotUpdate = async (
    slot: ScheduleSlotItem,
    startTime: string,
    endTime: string,
    confirmedConflictIds?: string[],
  ) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const outcome = await updateScheduleSlot(
        slot.id,
        {
          startTime,
          endTime,
          ...(confirmedConflictIds && confirmedConflictIds.length > 0
            ? { confirmedConflictIds }
            : {}),
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return

      if (outcome.kind === 'conflicts') {
        setPendingConflicts({
          slot,
          startTime,
          endTime,
          conflicts: outcome.conflicts,
          requestId: outcome.requestId || null,
        })
        return
      }

      const versionNote =
        outcome.id !== slot.id
          ? `Server membuat versi slot baru dengan ID ${outcome.id} (menggantikan ID lama ${slot.id}).`
          : `Jam slot tetap menggunakan ID ${outcome.id}.`

      setPendingConflicts(null)
      setEditingSlot(null)
      setFeedback({
        kind: 'success',
        title: 'Jam Slot Waktu Berhasil Diperbarui',
        message: `Slot #${slot.slotNumber} (${slot.dormitoryName}) kini berlaku ${startTime} – ${endTime} WIB. ${versionNote}`,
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
          // Never auto-confirm on 409; clear pending confirmation and reload latest data
          setPendingConflicts(null)
          setFeedback({
            kind: 'warning',
            title: 'Perubahan Slot Ditolak — Perlu Tinjau Ulang',
            message: `${error.message} Daftar bentrok atau status slot kemungkinan telah berubah. Data dimuat ulang; periksa kembali sebelum mengajukan perubahan.`,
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
            title: 'Hasil Pembaruan Slot Belum Pasti',
            message: `${error.message} Server mungkin sudah menyimpan versi slot baru. Muat ulang dan periksa daftar slot sebelum mencoba lagi.`,
            code: error.code,
            requestId: error.requestId,
          })
        } else {
          setFeedback({
            kind: 'error',
            title: 'Gagal Memperbarui Jam Slot',
            message: error.message,
            code: error.code,
            requestId: error.requestId,
          })
        }
      } else {
        setPendingConflicts(null)
        setFeedback({
          kind: 'warning',
          title: 'Hasil Pembaruan Slot Belum Pasti',
          message:
            'Koneksi terputus saat memperbarui jam slot. Periksa daftar slot terbaru sebelum mencoba lagi.',
          code: 'NETWORK_ERROR',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsMutating(false)
    }
  }

  const handleCloseSlot = async () => {
    if (isMutating || !closingSlot) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await closeScheduleSlot(
        closingSlot.id,
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      const archivedLabel = `Slot #${closingSlot.slotNumber} (${closingSlot.dormitoryName})`
      setClosingSlot(null)
      setFeedback({
        kind: 'success',
        title: 'Slot Waktu Berhasil Diarsipkan',
        message: `${archivedLabel} telah diarsipkan dan tidak lagi aktif untuk jadwal baru.`,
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
          kind: error.status === 409 ? 'warning' : 'error',
          title:
            error.status === 409
              ? 'Arsip Slot Ditolak'
              : 'Gagal Mengarsipkan Slot Waktu',
          message:
            error.status === 409
              ? `${error.message} Akhiri terlebih dahulu seluruh jadwal aktif yang masih memakai slot ini.`
              : error.message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'warning',
          title: 'Status Arsip Slot Belum Pasti',
          message:
            'Koneksi terputus saat mengarsipkan slot. Muat ulang daftar slot untuk memeriksa status terbaru.',
          code: 'NETWORK_ERROR',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsMutating(false)
    }
  }

  const hasActiveSearch = Boolean(search)

  return (
    <div className="space-y-4">
      <Alert className="border-sky-500/30 bg-sky-500/5 text-foreground">
        <Info aria-hidden="true" className="text-sky-600" />
        <AlertTitle>Jam Waktu Jakarta (WIB) &amp; Versi Slot</AlertTitle>
        <AlertDescription>
          Seluruh jam slot ditampilkan dan dimasukkan dalam{' '}
          <strong>waktu lokal Jakarta (WIB, HH:mm)</strong> dalam satu hari yang
          sama. Mengubah jam slot akan membentuk <strong>versi slot baru</strong>{' '}
          dengan ID baru dari server; bila memicu bentrok jadwal aktif, server
          menahan perubahan sampai Anda meninjau dan mengonfirmasi seluruh
          konflik.
        </AlertDescription>
      </Alert>

      <TeachingFeedbackAlert feedback={feedback} />

      <Card>
        <CardHeader className="border-b border-border/70">
          <div className="min-w-0">
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock aria-hidden="true" size={16} className="text-primary" />
              Daftar Slot Waktu Aktif
            </CardTitle>
            <CardDescription>
              {status === 'ready'
                ? `${pagination.total} slot aktif dalam cakupan akses Anda`
                : 'Memuat daftar slot waktu jadwal pelajaran'}
            </CardDescription>
          </div>
          <CardAction className="flex flex-wrap items-center gap-2">
            {canCreateSlot && (
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  setFeedback(null)
                  setEditingSlot(null)
                  setClosingSlot(null)
                  setPendingConflicts(null)
                  setShowCreateForm((prev) => !prev)
                }}
              >
                {showCreateForm ? (
                  <>
                    <X aria-hidden="true" size={14} />
                    Tutup Form
                  </>
                ) : (
                  <>
                    <Plus aria-hidden="true" size={14} />
                    Tambah Slot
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
          {showCreateForm && canCreateSlot && (
            <form
              onSubmit={(e) => void createForm.handleSubmit(handleCreate)(e)}
              noValidate
              className="space-y-4 rounded-xl border border-primary/30 bg-muted/20 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">
                    Tambah Slot Waktu Baru
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Jam mulai harus lebih awal daripada jam selesai (WIB).
                  </p>
                </div>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Tutup form tambah slot"
                  onClick={() => setShowCreateForm(false)}
                >
                  <X aria-hidden="true" size={14} />
                </Button>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="space-y-1.5">
                  <Label htmlFor="create-slot-dormitory">Asrama</Label>
                  <Select
                    value={selectedCreateDormId || NONE_VALUE}
                    onValueChange={(val) =>
                      createForm.setValue(
                        'dormitoryId',
                        !val || val === NONE_VALUE ? '' : val,
                        { shouldValidate: true },
                      )
                    }
                    disabled={isMutating}
                  >
                    <SelectTrigger
                      id="create-slot-dormitory"
                      className="w-full bg-background"
                    >
                      <SelectValue>{selectedCreateDormLabel}</SelectValue>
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
                  {createForm.formState.errors.dormitoryId?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {createForm.formState.errors.dormitoryId.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="create-slot-number">
                    Nomor Slot (1–999)
                  </Label>
                  <Input
                    id="create-slot-number"
                    type="number"
                    min={1}
                    max={999}
                    className="bg-background"
                    disabled={isMutating}
                    {...createForm.register('slotNumber')}
                  />
                  {createForm.formState.errors.slotNumber?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {createForm.formState.errors.slotNumber.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="create-slot-start">Jam Mulai (WIB)</Label>
                  <Input
                    id="create-slot-start"
                    type="time"
                    className="bg-background"
                    disabled={isMutating}
                    {...createForm.register('startTime')}
                  />
                  {createForm.formState.errors.startTime?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {createForm.formState.errors.startTime.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="create-slot-end">Jam Selesai (WIB)</Label>
                  <Input
                    id="create-slot-end"
                    type="time"
                    className="bg-background"
                    disabled={isMutating}
                    {...createForm.register('endTime')}
                  />
                  {createForm.formState.errors.endTime?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {createForm.formState.errors.endTime.message}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isMutating}
                  onClick={() => setShowCreateForm(false)}
                >
                  Batal
                </Button>
                <Button type="submit" size="sm" disabled={isMutating}>
                  {isMutating ? (
                    <>
                      <Loader2
                        aria-hidden="true"
                        size={14}
                        className="animate-spin"
                      />
                      Menyimpan…
                    </>
                  ) : (
                    'Simpan Slot'
                  )}
                </Button>
              </div>
            </form>
          )}

          {editingSlot && canEditSlot && (
            <div className="space-y-4 rounded-xl border border-primary/40 bg-muted/25 p-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold">
                    Ubah Jam Slot #{editingSlot.slotNumber} —{' '}
                    {editingSlot.dormitoryName}
                  </h3>
                  <p className="text-xs text-muted-foreground">
                    Jam saat ini: {editingSlot.startTime} –{' '}
                    {editingSlot.endTime} WIB. Mengubah jam akan menghasilkan ID
                    versi slot baru dari server.
                  </p>
                </div>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Tutup form ubah jam slot"
                  disabled={isMutating}
                  onClick={() => {
                    setEditingSlot(null)
                    setPendingConflicts(null)
                  }}
                >
                  <X aria-hidden="true" size={14} />
                </Button>
              </div>

              <form
                onSubmit={(e) =>
                  void editForm.handleSubmit((values) =>
                    submitSlotUpdate(
                      editingSlot,
                      values.startTime,
                      values.endTime,
                    ),
                  )(e)
                }
                noValidate
                className="space-y-3"
              >
                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="edit-slot-start">Jam Mulai (WIB)</Label>
                    <Input
                      id="edit-slot-start"
                      type="time"
                      className="bg-background"
                      disabled={isMutating}
                      {...editForm.register('startTime', {
                        onChange: () => setPendingConflicts(null),
                      })}
                    />
                    {editForm.formState.errors.startTime?.message && (
                      <p className="text-xs font-medium text-destructive">
                        {editForm.formState.errors.startTime.message}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="edit-slot-end">Jam Selesai (WIB)</Label>
                    <Input
                      id="edit-slot-end"
                      type="time"
                      className="bg-background"
                      disabled={isMutating}
                      {...editForm.register('endTime', {
                        onChange: () => setPendingConflicts(null),
                      })}
                    />
                    {editForm.formState.errors.endTime?.message && (
                      <p className="text-xs font-medium text-destructive">
                        {editForm.formState.errors.endTime.message}
                      </p>
                    )}
                  </div>
                </div>

                {pendingConflicts && (
                  <ScheduleConflictsBox
                    title="Bentrok Jadwal Terdeteksi saat Mengubah Jam Slot"
                    description={`Mengubah Slot #${pendingConflicts.slot.slotNumber} menjadi ${pendingConflicts.startTime} – ${pendingConflicts.endTime} WIB bertabrakan dengan ${pendingConflicts.conflicts.length} jadwal aktif di bawah ini. Konfirmasi untuk menonaktifkan bentrok tersebut dan menerapkan jam baru.`}
                    conflicts={pendingConflicts.conflicts}
                    requestId={pendingConflicts.requestId}
                    confirmLabel="Konfirmasi & Terapkan Jam Baru"
                    isSubmitting={isMutating}
                    onCancel={() => setPendingConflicts(null)}
                    onConfirm={() =>
                      void submitSlotUpdate(
                        pendingConflicts.slot,
                        pendingConflicts.startTime,
                        pendingConflicts.endTime,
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
                      setEditingSlot(null)
                      setPendingConflicts(null)
                    }}
                  >
                    Batal
                  </Button>
                  <Button type="submit" size="sm" disabled={isMutating}>
                    {isMutating ? (
                      <>
                        <Loader2
                          aria-hidden="true"
                          size={14}
                          className="animate-spin"
                        />
                        Memeriksa &amp; Menyimpan…
                      </>
                    ) : (
                      'Simpan Jam Slot'
                    )}
                  </Button>
                </div>
              </form>
            </div>
          )}

          {closingSlot && canCloseSlot && (
            <div
              role="alert"
              className="space-y-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-amber-950 dark:text-amber-100"
            >
              <p className="text-xs leading-relaxed">
                Arsipkan{' '}
                <strong>
                  Slot #{closingSlot.slotNumber} ({closingSlot.startTime} –{' '}
                  {closingSlot.endTime} WIB)
                </strong>{' '}
                pada asrama <strong>{closingSlot.dormitoryName}</strong>? Slot
                yang masih digunakan oleh jadwal aktif akan ditolak oleh server.
              </p>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  disabled={isMutating}
                  onClick={() => setClosingSlot(null)}
                >
                  Batal
                </Button>
                <Button
                  type="button"
                  size="xs"
                  variant="destructive"
                  disabled={isMutating}
                  onClick={() => void handleCloseSlot()}
                >
                  {isMutating ? (
                    <>
                      <Loader2
                        aria-hidden="true"
                        size={12}
                        className="animate-spin"
                      />
                      Mengarsipkan…
                    </>
                  ) : (
                    'Ya, Arsipkan Slot'
                  )}
                </Button>
              </div>
            </div>
          )}

          <form
            onSubmit={(e) =>
              void searchForm.handleSubmit((values) =>
                onApplySearch(values.search),
              )(e)
            }
            noValidate
            className="flex flex-col gap-2 sm:flex-row sm:items-end"
          >
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="slot-search-input">
                Cari Asrama atau Nomor Slot
              </Label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  size={15}
                  className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  id="slot-search-input"
                  type="search"
                  placeholder="Cari nama asrama atau nomor slot…"
                  className="pl-9"
                  {...searchForm.register('search')}
                />
              </div>
              {searchForm.formState.errors.search?.message && (
                <p className="text-xs font-medium text-destructive">
                  {searchForm.formState.errors.search.message}
                </p>
              )}
            </div>

            <div className="flex items-center gap-2">
              <Button type="submit" size="sm" variant="secondary">
                <Search aria-hidden="true" size={14} />
                Cari
              </Button>
              {hasActiveSearch && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onResetSearch}
                >
                  <RotateCcw aria-hidden="true" size={14} />
                  Reset
                </Button>
              )}
            </div>
          </form>

          {status === 'loading' ? (
            <div className="flex items-center justify-center gap-2 py-12 text-sm text-muted-foreground">
              <Loader2 aria-hidden="true" size={16} className="animate-spin" />
              Memuat daftar slot waktu…
            </div>
          ) : status === 'forbidden' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>
                Akses Slot Waktu Ditolak{errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription>
                <p>
                  {errorMessage ??
                    'Akun Anda tidak memiliki izin melihat daftar slot waktu.'}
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
                Gagal Memuat Slot Waktu{errorCode ? ` (${errorCode})` : ''}
              </AlertTitle>
              <AlertDescription className="space-y-2">
                <p>{errorMessage ?? 'Terjadi gangguan saat memuat slot.'}</p>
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
          ) : slots.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center">
              <p className="text-sm font-medium text-foreground">
                {hasActiveSearch
                  ? 'Tidak ada slot waktu yang cocok dengan pencarian'
                  : 'Belum ada slot waktu aktif'}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {hasActiveSearch
                  ? 'Coba ubah kata kunci pencarian atau reset filter.'
                  : 'Tambahkan slot waktu baru agar jadwal pelajaran dapat disusun.'}
              </p>
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-border/80">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Slot</TableHead>
                    <TableHead>Asrama</TableHead>
                    <TableHead>Jam (WIB)</TableHead>
                    <TableHead className="hidden md:table-cell">
                      ID Slot
                    </TableHead>
                    {(canEditSlot || canCloseSlot) && (
                      <TableHead className="text-right">Aksi</TableHead>
                    )}
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {slots.map((slot) => (
                    <TableRow key={slot.id}>
                      <TableCell className="font-semibold">
                        Slot #{slot.slotNumber}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-medium">
                            {slot.dormitoryName}
                          </span>
                          {groupBadge(slot.groupScope)}
                        </div>
                      </TableCell>
                      <TableCell className="font-mono text-xs">
                        {slot.startTime} – {slot.endTime} WIB
                      </TableCell>
                      <TableCell className="hidden font-mono text-[11px] text-muted-foreground md:table-cell">
                        {slot.id}
                      </TableCell>
                      {(canEditSlot || canCloseSlot) && (
                        <TableCell className="text-right">
                          <div className="flex justify-end gap-1.5">
                            {canEditSlot && (
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                disabled={isMutating}
                                onClick={() => openEdit(slot)}
                              >
                                <Edit3 aria-hidden="true" size={12} />
                                Ubah Jam
                              </Button>
                            )}
                            {canCloseSlot && (
                              <Button
                                type="button"
                                size="xs"
                                variant="outline"
                                disabled={isMutating}
                                onClick={() => {
                                  setFeedback(null)
                                  setShowCreateForm(false)
                                  setEditingSlot(null)
                                  setPendingConflicts(null)
                                  setClosingSlot(slot)
                                }}
                              >
                                <Archive aria-hidden="true" size={12} />
                                Arsipkan
                              </Button>
                            )}
                          </div>
                        </TableCell>
                      )}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>

        {status === 'ready' && pagination.totalPages > 1 && (
          <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70">
            <p className="text-xs text-muted-foreground">
              Halaman {pagination.page} dari {pagination.totalPages} (total{' '}
              {pagination.total} slot)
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
