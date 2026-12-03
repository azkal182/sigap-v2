import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  Building2,
  Check,
  Edit3,
  GraduationCap,
  Info,
  Layers,
  Link2,
  Loader2,
  Plus,
  Save,
  Unlink,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'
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
import { StudentGroupBadge } from '@/features/students'
import { ApiClientError } from '@/lib/api-client'
import {
  attachTrackToDormitory,
  createAcademicTrack,
  detachTrackFromDormitory,
  reorderTrackInDormitory,
  updateAcademicTrack,
  updateDormitory,
  type AcademicStructure,
  type AcademicStructureTrack,
  type DormitoryItem,
} from '../api/academic'
import {
  attachTrackFormSchema,
  createTrackFormSchema,
  reorderTrackFormSchema,
  updateDormitoryFormSchema,
  updateTrackFormSchema,
  type AttachTrackFormValues,
  type CreateTrackFormValues,
  type ReorderTrackFormValues,
  type UpdateDormitoryFormValues,
  type UpdateTrackFormValues,
} from '../schemas/academic-schemas'
import {
  AcademicFeedbackAlert,
  type AcademicMutationFeedback,
} from './AcademicFeedbackAlert'
import { TrackClassesSection } from './TrackClassesSection'
import { TrackSksSection } from './TrackSksSection'
import { TrackSubjectsSection } from './TrackSubjectsSection'

export interface DormitoryStructureWorkspaceProps {
  dormitory: DormitoryItem
  structure: AcademicStructure
  requestId: string | null
  canEdit: boolean
  initialFeedback?: AcademicMutationFeedback | null
  selectedTrackId: string
  activeSubTab: TrackSubTab
  onSelectTrackId: (trackId: string) => void
  onSelectSubTab: (tab: TrackSubTab) => void
  onRefreshStructure: (
    feedback: AcademicMutationFeedback,
    refreshAccessToo?: boolean,
  ) => Promise<void>
  onUnauthenticated: () => void
}

export type TrackSubTab = 'classes' | 'subjects' | 'sks'

export function DormitoryStructureWorkspace({
  dormitory,
  structure,
  requestId,
  canEdit,
  initialFeedback = null,
  selectedTrackId,
  activeSubTab,
  onSelectTrackId,
  onSelectSubTab,
  onRefreshStructure,
  onUnauthenticated,
}: DormitoryStructureWorkspaceProps) {
  const sortedTracks = [...structure.tracks].sort(
    (a, b) => a.dormitoryLevel - b.dormitoryLevel || a.name.localeCompare(b.name),
  )

  const [showCreateTrack, setShowCreateTrack] = useState(false)
  const [showAttachTrack, setShowAttachTrack] = useState(false)
  const [showEditTrack, setShowEditTrack] = useState(false)
  const [showReorderTrack, setShowReorderTrack] = useState(false)
  const [confirmDetachTrack, setConfirmDetachTrack] = useState(false)
  const [isMutating, setIsMutating] = useState(false)
  const [feedback, setFeedback] = useState<AcademicMutationFeedback | null>(
    initialFeedback,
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

  const selectedTrack: AcademicStructureTrack | null =
    sortedTracks.find((t) => t.id === selectedTrackId) ??
    sortedTracks[0] ??
    null

  const dormForm = useForm<UpdateDormitoryFormValues>({
    resolver: zodResolver(updateDormitoryFormSchema),
    defaultValues: {
      name: dormitory.name,
      level: String(dormitory.level ?? 0),
    },
  })

  const createTrackForm = useForm<CreateTrackFormValues>({
    resolver: zodResolver(createTrackFormSchema),
    defaultValues: {
      name: '',
      targetDays: '180',
      level: String(sortedTracks.length + 1),
    },
  })

  const attachTrackForm = useForm<AttachTrackFormValues>({
    resolver: zodResolver(attachTrackFormSchema),
    defaultValues: {
      trackId: '',
      level: String(sortedTracks.length + 1),
    },
  })

  const editTrackForm = useForm<UpdateTrackFormValues>({
    resolver: zodResolver(updateTrackFormSchema),
    defaultValues: {
      name: selectedTrack?.name ?? '',
      targetDays: String(selectedTrack?.targetDays ?? 0),
    },
  })

  const reorderTrackForm = useForm<ReorderTrackFormValues>({
    resolver: zodResolver(reorderTrackFormSchema),
    defaultValues: {
      level: String(selectedTrack?.dormitoryLevel ?? 1),
    },
  })

  const handleSelectTrack = (track: AcademicStructureTrack) => {
    onSelectTrackId(track.id)
    setShowEditTrack(false)
    setShowReorderTrack(false)
    setConfirmDetachTrack(false)
    setFeedback(null)
  }

  const handleUpdateDormitory = async (values: UpdateDormitoryFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await updateDormitory(
        dormitory.id,
        {
          name: values.name.trim(),
          level: Number.parseInt(values.level.trim(), 10),
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      const nextFeedback: AcademicMutationFeedback = {
        kind: 'success',
        title: 'Detail Asrama Diperbarui',
        message: `Asrama "${values.name.trim()}" (Level ${values.level.trim()}) berhasil disimpan.`,
        requestId: response.meta.requestId || null,
      }
      setFeedback(nextFeedback)
      await onRefreshStructure(nextFeedback, true)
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
          kind: 'error',
          title: 'Gagal Memperbarui Asrama',
          message: error.message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Memperbarui Asrama',
          message: 'Terjadi gangguan saat menyimpan perubahan asrama.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsMutating(false)
    }
  }

  const handleCreateTrack = async (values: CreateTrackFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await createAcademicTrack(
        dormitory.id,
        {
          name: values.name.trim(),
          targetDays: Number.parseInt(values.targetDays.trim(), 10),
          level: Number.parseInt(values.level.trim(), 10),
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      setShowCreateTrack(false)
      onSelectTrackId(response.data.id)
      const nextFeedback: AcademicMutationFeedback = {
        kind: 'success',
        title: 'Fan Baru Berhasil Dibuat',
        message: `Fan "${values.name.trim()}" telah dibuat dan dihubungkan ke ${dormitory.name}.`,
        requestId: response.meta.requestId || null,
      }
      setFeedback(nextFeedback)
      await onRefreshStructure(nextFeedback)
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
          kind: 'error',
          title: 'Gagal Membuat Fan',
          message: error.message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Membuat Fan',
          message: 'Terjadi gangguan saat membuat fan baru.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsMutating(false)
    }
  }

  const handleAttachTrack = async (values: AttachTrackFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await attachTrackToDormitory(
        dormitory.id,
        values.trackId.trim(),
        { level: Number.parseInt(values.level.trim(), 10) },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      setShowAttachTrack(false)
      onSelectTrackId(values.trackId.trim())
      const nextFeedback: AcademicMutationFeedback = {
        kind: 'success',
        title: 'Fan Berhasil Dihubungkan',
        message: `Fan berhasil dihubungkan ke ${dormitory.name} pada urutan #${values.level.trim()}.`,
        requestId: response.meta.requestId || null,
      }
      setFeedback(nextFeedback)
      await onRefreshStructure(nextFeedback)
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
        const message =
          error.status === 409
            ? 'Fan sudah terhubung atau urutan fan pada asrama tidak konsisten sehingga memerlukan rekonsiliasi.'
            : error.status === 403 || error.status === 404
              ? 'Fan tidak ditemukan atau Anda tidak memiliki hak atas seluruh asrama yang terkait dengan fan tersebut.'
              : error.message
        setFeedback({
          kind: error.status === 409 ? 'warning' : 'error',
          title: 'Gagal Menghubungkan Fan',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Menghubungkan Fan',
          message: 'Terjadi gangguan saat menghubungkan fan.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsMutating(false)
    }
  }

  const handleUpdateTrack = async (values: UpdateTrackFormValues) => {
    if (isMutating || !selectedTrack) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await updateAcademicTrack(
        selectedTrack.id,
        {
          name: values.name.trim(),
          targetDays: Number.parseInt(values.targetDays.trim(), 10),
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      setShowEditTrack(false)
      const nextFeedback: AcademicMutationFeedback = {
        kind: 'success',
        title: 'Fan Berhasil Diperbarui',
        message: `Fan diperbarui menjadi "${values.name.trim()}" (target ${values.targetDays.trim()} hari).`,
        requestId: response.meta.requestId || null,
      }
      setFeedback(nextFeedback)
      await onRefreshStructure(nextFeedback)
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
        const message =
          error.status === 403 || error.status === 404
            ? 'Perubahan fan bersama memerlukan hak akses atas seluruh asrama yang menggunakan fan ini.'
            : error.message
        setFeedback({
          kind: 'error',
          title: 'Gagal Memperbarui Fan',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Memperbarui Fan',
          message: 'Terjadi gangguan saat memperbarui fan.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsMutating(false)
    }
  }

  const handleReorderTrack = async (values: ReorderTrackFormValues) => {
    if (isMutating || !selectedTrack) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await reorderTrackInDormitory(
        dormitory.id,
        selectedTrack.id,
        { level: Number.parseInt(values.level.trim(), 10) },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      setShowReorderTrack(false)
      const nextFeedback: AcademicMutationFeedback = {
        kind: 'success',
        title: 'Urutan Fan Diperbarui',
        message: `Urutan fan "${selectedTrack.name}" pada ${dormitory.name} diubah ke #${values.level.trim()}.`,
        requestId: response.meta.requestId || null,
      }
      setFeedback(nextFeedback)
      await onRefreshStructure(nextFeedback)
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
        const message =
          error.status === 409
            ? 'Urutan fan bertabrakan atau tidak konsisten sehingga ditahan untuk rekonsiliasi.'
            : error.message
        setFeedback({
          kind: error.status === 409 ? 'warning' : 'error',
          title: 'Gagal Mengubah Urutan Fan',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Mengubah Urutan Fan',
          message: 'Terjadi gangguan saat mengubah urutan fan.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsMutating(false)
    }
  }

  const handleDetachTrack = async () => {
    if (isMutating || !selectedTrack) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await detachTrackFromDormitory(
        dormitory.id,
        selectedTrack.id,
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      setConfirmDetachTrack(false)
      onSelectTrackId('')
      const nextFeedback: AcademicMutationFeedback = {
        kind: 'success',
        title: 'Hubungan Fan Dilepas',
        message: `Fan "${selectedTrack.name}" berhasil dilepas dari ${dormitory.name}.`,
        requestId: response.meta.requestId || null,
      }
      setFeedback(nextFeedback)
      await onRefreshStructure(nextFeedback)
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
        const message =
          error.status === 409
            ? 'Hubungan fan tidak dapat dilepas karena masih memiliki kelas pada asrama ini (termasuk kelas nonaktif) untuk menjaga akses terhadap riwayat santri.'
            : error.message
        setConfirmDetachTrack(false)
        setFeedback({
          kind: error.status === 409 ? 'warning' : 'error',
          title:
            error.status === 409
              ? 'Pelepasan Hubungan Fan Ditolak'
              : 'Gagal Melepas Hubungan Fan',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setConfirmDetachTrack(false)
        setFeedback({
          kind: 'error',
          title: 'Gagal Melepas Hubungan Fan',
          message: 'Terjadi gangguan saat melepas hubungan fan.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsMutating(false)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/academic/dormitories"
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          <ArrowLeft aria-hidden="true" size={14} />
          Kembali ke Daftar Asrama
        </Link>
      </div>

      <AcademicFeedbackAlert feedback={feedback} />

      {/* Dormitory detail & edit card */}
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Building2 aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg font-semibold">
                    {dormitory.name}
                  </CardTitle>
                  <StudentGroupBadge group={dormitory.groupScope} />
                  <Badge variant="outline" className="font-mono text-xs">
                    Level {dormitory.level ?? '—'}
                  </Badge>
                </div>
                <CardDescription className="mt-0.5">
                  Kelompok Putra/Putri bersifat tetap dan tidak dapat diubah
                  melalui penyuntingan asrama.
                </CardDescription>
              </div>
            </div>
            {requestId && (
              <span className="font-mono text-xs text-muted-foreground">
                ID permintaan: {requestId}
              </span>
            )}
          </div>
        </CardHeader>

        {canEdit && (
          <CardContent className="pt-4">
            <form
              onSubmit={(e) =>
                void dormForm.handleSubmit(handleUpdateDormitory)(e)
              }
              noValidate
              className="grid gap-3 sm:grid-cols-12 sm:items-end"
            >
              <div className="space-y-1.5 sm:col-span-6">
                <Label htmlFor="edit-dorm-name">Nama Asrama</Label>
                <Input
                  id="edit-dorm-name"
                  type="text"
                  disabled={isMutating}
                  {...dormForm.register('name')}
                />
                {dormForm.formState.errors.name?.message && (
                  <p className="text-xs font-medium text-destructive">
                    {dormForm.formState.errors.name.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5 sm:col-span-3">
                <Label htmlFor="edit-dorm-level">Level / Urutan</Label>
                <Input
                  id="edit-dorm-level"
                  type="number"
                  step="1"
                  disabled={isMutating}
                  {...dormForm.register('level')}
                />
                {dormForm.formState.errors.level?.message && (
                  <p className="text-xs font-medium text-destructive">
                    {dormForm.formState.errors.level.message}
                  </p>
                )}
              </div>

              <div className="sm:col-span-3">
                <Button
                  type="submit"
                  size="sm"
                  className="w-full"
                  disabled={isMutating}
                >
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
                    <>
                      <Save aria-hidden="true" size={14} />
                      Simpan Asrama
                    </>
                  )}
                </Button>
              </div>
            </form>
          </CardContent>
        )}
      </Card>

      {/* Shared data warning */}
      <Alert className="bg-muted/35">
        <Info aria-hidden="true" />
        <AlertTitle>Data Bersama Lintas Asrama</AlertTitle>
        <AlertDescription>
          Fan, mata pelajaran, dan SKS dapat digunakan bersama oleh beberapa
          asrama. Setiap perubahan data bersama memerlukan hak akses atas{' '}
          <strong>seluruh asrama terkait</strong> dan diverifikasi akhir oleh
          server.
        </AlertDescription>
      </Alert>

      {/* Tracks & Nested Structure */}
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Layers aria-hidden="true" size={19} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Struktur Fan, Kelas, Mapel &amp; SKS</CardTitle>
                  <Badge variant="secondary">{sortedTracks.length} Fan</Badge>
                </div>
                <CardDescription>
                  Pilih fan pada asrama ini untuk melihat atau mengelola kelas,
                  mata pelajaran, dan versi SKS.
                </CardDescription>
              </div>
            </div>

            {canEdit && (
              <CardAction className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setFeedback(null)
                    setShowAttachTrack(false)
                    setShowCreateTrack((prev) => !prev)
                    createTrackForm.reset({
                      name: '',
                      targetDays: '180',
                      level: String(sortedTracks.length + 1),
                    })
                  }}
                >
                  <Plus aria-hidden="true" size={14} />
                  Buat Fan Baru
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setFeedback(null)
                    setShowCreateTrack(false)
                    setShowAttachTrack((prev) => !prev)
                    attachTrackForm.reset({
                      trackId: '',
                      level: String(sortedTracks.length + 1),
                    })
                  }}
                >
                  <Link2 aria-hidden="true" size={14} />
                  Hubungkan Fan
                </Button>
              </CardAction>
            )}
          </div>
        </CardHeader>

        <CardContent className="space-y-5 pt-4">
          {/* Create new track form */}
          {showCreateTrack && canEdit && (
            <form
              onSubmit={(e) =>
                void createTrackForm.handleSubmit(handleCreateTrack)(e)
              }
              noValidate
              className="space-y-3 rounded-xl border border-primary/30 bg-muted/20 p-4"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-foreground">
                  Buat Fan Baru &amp; Hubungkan ke {dormitory.name}
                </h4>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Tutup form buat fan"
                  onClick={() => setShowCreateTrack(false)}
                  disabled={isMutating}
                >
                  <X aria-hidden="true" size={14} />
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="create-track-name">Nama Fan</Label>
                  <Input
                    id="create-track-name"
                    type="text"
                    placeholder="Contoh: Fan Jurumiyah"
                    className="bg-background"
                    disabled={isMutating}
                    {...createTrackForm.register('name')}
                  />
                  {createTrackForm.formState.errors.name?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {createTrackForm.formState.errors.name.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="create-track-days">Target Hari (≥ 0)</Label>
                  <Input
                    id="create-track-days"
                    type="number"
                    min={0}
                    step={1}
                    className="bg-background"
                    disabled={isMutating}
                    {...createTrackForm.register('targetDays')}
                  />
                  {createTrackForm.formState.errors.targetDays?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {createTrackForm.formState.errors.targetDays.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="create-track-level">
                    Urutan di Asrama (≥ 1)
                  </Label>
                  <Input
                    id="create-track-level"
                    type="number"
                    min={1}
                    step={1}
                    className="bg-background"
                    disabled={isMutating}
                    {...createTrackForm.register('level')}
                  />
                  {createTrackForm.formState.errors.level?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {createTrackForm.formState.errors.level.message}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setShowCreateTrack(false)}
                  disabled={isMutating}
                >
                  Batal
                </Button>
                <Button type="submit" size="xs" disabled={isMutating}>
                  Simpan Fan Baru
                </Button>
              </div>
            </form>
          )}

          {/* Attach existing track form */}
          {showAttachTrack && canEdit && (
            <form
              onSubmit={(e) =>
                void attachTrackForm.handleSubmit(handleAttachTrack)(e)
              }
              noValidate
              className="space-y-3 rounded-xl border border-primary/30 bg-muted/20 p-4"
            >
              <div className="flex items-center justify-between">
                <div>
                  <h4 className="text-sm font-semibold text-foreground">
                    Hubungkan Fan yang Sudah Ada
                  </h4>
                  <p className="text-xs text-muted-foreground">
                    Katalog global fan belum tersedia pada backend saat ini;
                    masukkan UUID fan yang sudah ada dalam cakupan Anda.
                  </p>
                </div>
                <Button
                  type="button"
                  size="icon-xs"
                  variant="ghost"
                  aria-label="Tutup form hubungkan fan"
                  onClick={() => setShowAttachTrack(false)}
                  disabled={isMutating}
                >
                  <X aria-hidden="true" size={14} />
                </Button>
              </div>
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="space-y-1.5 sm:col-span-2">
                  <Label htmlFor="attach-track-id">UUID Fan</Label>
                  <Input
                    id="attach-track-id"
                    type="text"
                    placeholder="Contoh: 00000000-0000-4000-8000-000000000401"
                    className="bg-background font-mono text-xs"
                    disabled={isMutating}
                    {...attachTrackForm.register('trackId')}
                  />
                  {attachTrackForm.formState.errors.trackId?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {attachTrackForm.formState.errors.trackId.message}
                    </p>
                  )}
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="attach-track-level">
                    Urutan di Asrama (≥ 1)
                  </Label>
                  <Input
                    id="attach-track-level"
                    type="number"
                    min={1}
                    step={1}
                    className="bg-background"
                    disabled={isMutating}
                    {...attachTrackForm.register('level')}
                  />
                  {attachTrackForm.formState.errors.level?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {attachTrackForm.formState.errors.level.message}
                    </p>
                  )}
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <Button
                  type="button"
                  size="xs"
                  variant="outline"
                  onClick={() => setShowAttachTrack(false)}
                  disabled={isMutating}
                >
                  Batal
                </Button>
                <Button type="submit" size="xs" disabled={isMutating}>
                  Hubungkan Fan
                </Button>
              </div>
            </form>
          )}

          {sortedTracks.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-10 text-center">
              <p className="text-sm font-medium text-foreground">
                Belum ada fan terhubung pada asrama ini
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Buat fan baru atau hubungkan fan yang sudah ada untuk mulai
                mengelola kelas, mata pelajaran, dan SKS.
              </p>
            </div>
          ) : (
            <div className="grid gap-5 lg:grid-cols-12">
              {/* Left track selector list */}
              <div className="space-y-2 lg:col-span-4">
                <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Urutan Fan di Asrama
                </p>
                <ul className="space-y-2">
                  {sortedTracks.map((track) => {
                    const isSelected = selectedTrack?.id === track.id
                    return (
                      <li key={track.id}>
                        <button
                          type="button"
                          onClick={() => handleSelectTrack(track)}
                          aria-pressed={isSelected}
                          className={`w-full rounded-xl border p-3 text-left transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                            isSelected
                              ? 'border-primary bg-primary/5 shadow-2xs'
                              : 'border-border/80 bg-card hover:bg-muted/40'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-sm font-semibold text-foreground">
                              {track.name}
                            </span>
                            <Badge
                              variant={isSelected ? 'default' : 'outline'}
                              className="shrink-0 font-mono text-[11px]"
                            >
                              #{track.dormitoryLevel}
                            </Badge>
                          </div>
                          <div className="mt-1.5 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
                            <span>{track.classes.length} kelas</span>
                            <span>·</span>
                            <span>{track.subjects.length} mapel</span>
                            <span>·</span>
                            <span>{track.sks.length} SKS</span>
                          </div>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>

              {/* Right selected track workspace */}
              {selectedTrack && (
                <div className="space-y-4 rounded-xl border border-border/80 bg-card p-4 lg:col-span-8">
                  <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-start">
                    <div className="min-w-0 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="text-base font-semibold text-foreground">
                          {selectedTrack.name}
                        </h3>
                        <Badge variant="outline" className="font-mono text-xs">
                          Urutan #{selectedTrack.dormitoryLevel}
                        </Badge>
                        {selectedTrack.targetDays !== null && (
                          <Badge variant="secondary" className="text-xs">
                            Target {selectedTrack.targetDays} hari
                          </Badge>
                        )}
                      </div>
                      <p className="font-mono text-[11px] text-muted-foreground">
                        UUID Fan: {selectedTrack.id}
                      </p>
                    </div>

                    {canEdit && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            setShowReorderTrack(false)
                            setConfirmDetachTrack(false)
                            setShowEditTrack((prev) => !prev)
                            editTrackForm.reset({
                              name: selectedTrack.name,
                              targetDays: String(
                                selectedTrack.targetDays ?? 0,
                              ),
                            })
                          }}
                        >
                          <Edit3 aria-hidden="true" size={12} />
                          Ubah Fan
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => {
                            setShowEditTrack(false)
                            setConfirmDetachTrack(false)
                            setShowReorderTrack((prev) => !prev)
                            reorderTrackForm.reset({
                              level: String(selectedTrack.dormitoryLevel),
                            })
                          }}
                        >
                          <ArrowUpDown aria-hidden="true" size={12} />
                          Urutan
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          className="text-destructive hover:text-destructive"
                          onClick={() => {
                            setShowEditTrack(false)
                            setShowReorderTrack(false)
                            setConfirmDetachTrack(true)
                          }}
                        >
                          <Unlink aria-hidden="true" size={12} />
                          Lepas
                        </Button>
                      </div>
                    )}
                  </div>

                  {/* Inline edit track form */}
                  {showEditTrack && canEdit && (
                    <form
                      onSubmit={(e) =>
                        void editTrackForm.handleSubmit(handleUpdateTrack)(e)
                      }
                      noValidate
                      className="grid gap-3 rounded-xl border border-primary/30 bg-muted/20 p-3.5 sm:grid-cols-12 sm:items-end"
                    >
                      <div className="space-y-1.5 sm:col-span-6">
                        <Label htmlFor="edit-track-name">Nama Fan</Label>
                        <Input
                          id="edit-track-name"
                          type="text"
                          className="bg-background"
                          disabled={isMutating}
                          {...editTrackForm.register('name')}
                        />
                        {editTrackForm.formState.errors.name?.message && (
                          <p className="text-xs font-medium text-destructive">
                            {editTrackForm.formState.errors.name.message}
                          </p>
                        )}
                      </div>
                      <div className="space-y-1.5 sm:col-span-3">
                        <Label htmlFor="edit-track-days">Target Hari</Label>
                        <Input
                          id="edit-track-days"
                          type="number"
                          min={0}
                          step={1}
                          className="bg-background"
                          disabled={isMutating}
                          {...editTrackForm.register('targetDays')}
                        />
                      </div>
                      <div className="flex gap-2 sm:col-span-3">
                        <Button
                          type="submit"
                          size="xs"
                          className="flex-1"
                          disabled={isMutating}
                        >
                          <Check aria-hidden="true" size={12} />
                          Simpan
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          onClick={() => setShowEditTrack(false)}
                          disabled={isMutating}
                        >
                          Batal
                        </Button>
                      </div>
                    </form>
                  )}

                  {/* Inline reorder track form */}
                  {showReorderTrack && canEdit && (
                    <form
                      onSubmit={(e) =>
                        void reorderTrackForm.handleSubmit(handleReorderTrack)(
                          e,
                        )
                      }
                      noValidate
                      className="flex flex-wrap items-end gap-3 rounded-xl border border-primary/30 bg-muted/20 p-3.5"
                    >
                      <div className="space-y-1.5">
                        <Label htmlFor="reorder-track-level">
                          Urutan Baru di {dormitory.name} (≥ 1)
                        </Label>
                        <Input
                          id="reorder-track-level"
                          type="number"
                          min={1}
                          step={1}
                          className="w-36 bg-background"
                          disabled={isMutating}
                          {...reorderTrackForm.register('level')}
                        />
                        {reorderTrackForm.formState.errors.level?.message && (
                          <p className="text-xs font-medium text-destructive">
                            {reorderTrackForm.formState.errors.level.message}
                          </p>
                        )}
                      </div>
                      <Button type="submit" size="xs" disabled={isMutating}>
                        Simpan Urutan
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => setShowReorderTrack(false)}
                        disabled={isMutating}
                      >
                        Batal
                      </Button>
                    </form>
                  )}

                  {/* Inline confirm detach track */}
                  {confirmDetachTrack && canEdit && (
                    <Alert className="border-amber-500/50 bg-amber-500/10">
                      <AlertTriangle
                        aria-hidden="true"
                        className="text-amber-600"
                      />
                      <AlertTitle>Konfirmasi Lepas Hubungan Fan</AlertTitle>
                      <AlertDescription className="space-y-2.5">
                        <p>
                          Lepas fan <strong>{selectedTrack.name}</strong> dari{' '}
                          <strong>{dormitory.name}</strong>? Pelepasan akan
                          ditolak (409) jika masih terdapat kelas pada asrama
                          ini, termasuk kelas nonaktif.
                        </p>
                        <div className="flex flex-wrap gap-2">
                          <Button
                            type="button"
                            size="xs"
                            variant="destructive"
                            disabled={isMutating}
                            onClick={() => void handleDetachTrack()}
                          >
                            {isMutating ? 'Melepas…' : 'Ya, Lepas Fan'}
                          </Button>
                          <Button
                            type="button"
                            size="xs"
                            variant="outline"
                            disabled={isMutating}
                            onClick={() => setConfirmDetachTrack(false)}
                          >
                            Batal
                          </Button>
                        </div>
                      </AlertDescription>
                    </Alert>
                  )}

                  {/* Sub-tabs: Classes / Subjects / SKS */}
                  <div
                    role="tablist"
                    aria-label="Detail struktur fan"
                    className="flex flex-wrap gap-2 border-b border-border/60 pb-3"
                  >
                    <Button
                      type="button"
                      role="tab"
                      aria-selected={activeSubTab === 'classes'}
                      size="sm"
                      variant={
                        activeSubTab === 'classes' ? 'default' : 'outline'
                      }
                      onClick={() => onSelectSubTab('classes')}
                    >
                      <GraduationCap aria-hidden="true" size={14} />
                      Kelas ({selectedTrack.classes.length})
                    </Button>
                    <Button
                      type="button"
                      role="tab"
                      aria-selected={activeSubTab === 'subjects'}
                      size="sm"
                      variant={
                        activeSubTab === 'subjects' ? 'default' : 'outline'
                      }
                      onClick={() => onSelectSubTab('subjects')}
                    >
                      <BookOpen aria-hidden="true" size={14} />
                      Mata Pelajaran ({selectedTrack.subjects.length})
                    </Button>
                    <Button
                      type="button"
                      role="tab"
                      aria-selected={activeSubTab === 'sks'}
                      size="sm"
                      variant={activeSubTab === 'sks' ? 'default' : 'outline'}
                      onClick={() => onSelectSubTab('sks')}
                    >
                      <Layers aria-hidden="true" size={14} />
                      SKS &amp; Versi ({selectedTrack.sks.length})
                    </Button>
                  </div>

                  {activeSubTab === 'classes' && (
                    <TrackClassesSection
                      key={`classes-${selectedTrack.id}`}
                      dormitoryId={dormitory.id}
                      trackId={selectedTrack.id}
                      trackName={selectedTrack.name}
                      classes={selectedTrack.classes}
                      canEdit={canEdit}
                      onChanged={async (nextFeedback) => {
                        setFeedback(nextFeedback)
                        await onRefreshStructure(nextFeedback)
                      }}
                      onUnauthenticated={onUnauthenticated}
                    />
                  )}

                  {activeSubTab === 'subjects' && (
                    <TrackSubjectsSection
                      key={`subjects-${selectedTrack.id}`}
                      trackId={selectedTrack.id}
                      trackName={selectedTrack.name}
                      subjects={selectedTrack.subjects}
                      canEdit={canEdit}
                      onChanged={async (nextFeedback) => {
                        setFeedback(nextFeedback)
                        await onRefreshStructure(nextFeedback)
                      }}
                      onUnauthenticated={onUnauthenticated}
                    />
                  )}

                  {activeSubTab === 'sks' && (
                    <TrackSksSection
                      key={`sks-${selectedTrack.id}`}
                      trackId={selectedTrack.id}
                      trackName={selectedTrack.name}
                      sksList={selectedTrack.sks}
                      canEdit={canEdit}
                      onChanged={async (nextFeedback) => {
                        setFeedback(nextFeedback)
                        await onRefreshStructure(nextFeedback)
                      }}
                      onUnauthenticated={onUnauthenticated}
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
