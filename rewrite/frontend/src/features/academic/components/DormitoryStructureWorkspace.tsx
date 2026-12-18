import { zodResolver } from '@hookform/resolvers/zod'
import {
  ArrowUpDown,
  BookOpen,
  Building2,
  Edit3,
  GraduationCap,
  Info,
  Layers,
  Link2,
  Loader2,
  Plus,
  Save,
  Unlink,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/shared'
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
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ApiClientError } from '@/lib/api-client'
import {
  detachTrackFromDormitory,
  updateDormitory,
  type AcademicStructure,
  type AcademicStructureTrack,
  type DormitoryItem,
} from '../api/academic'
import {
  updateDormitoryFormSchema,
  type UpdateDormitoryFormValues,
} from '../schemas/academic-schemas'
import {
  AcademicFeedbackAlert,
  type AcademicMutationFeedback,
} from './AcademicFeedbackAlert'
import { TrackClassesSection } from './TrackClassesSection'
import {
  AttachTrackDialog,
  CreateTrackDialog,
  EditTrackDialog,
  ReorderTrackDialog,
} from './TrackDialogs'
import { TrackSksSection } from './TrackSksSection'
import { TrackSubjectsSection } from './TrackSubjectsSection'

export type TrackSubTab = 'classes' | 'subjects' | 'sks'

export interface DormitoryStructureWorkspaceProps {
  dormitory: DormitoryItem
  structure: AcademicStructure
  canEdit: boolean
  selectedTrackId: string
  activeSubTab: TrackSubTab
  onSelectTrackId: (trackId: string) => void
  onSelectSubTab: (tab: TrackSubTab) => void
  onRefreshStructure: (refreshAccessToo?: boolean) => Promise<void>
  onUnauthenticated: () => void
}

export function DormitoryStructureWorkspace({
  dormitory,
  structure,
  canEdit,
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

  const selectedTrack: AcademicStructureTrack | null =
    sortedTracks.find((t) => t.id === selectedTrackId) ??
    sortedTracks[0] ??
    null

  const dormForm = useForm<UpdateDormitoryFormValues>({
    resolver: zodResolver(updateDormitoryFormSchema),
    defaultValues: {
      name: dormitory.name,
      level: String(dormitory.level ?? 1),
    },
  })

  useEffect(() => {
    dormForm.reset({
      name: dormitory.name,
      level: String(dormitory.level ?? 1),
    })
  }, [dormitory.id, dormitory.name, dormitory.level, dormForm])

  const handleSelectTrack = (track: AcademicStructureTrack) => {
    onSelectTrackId(track.id)
    setShowEditTrack(false)
    setShowReorderTrack(false)
    setConfirmDetachTrack(false)
    setFeedback(null)
  }

  const submitDormitory = async (values: UpdateDormitoryFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    const trimmedName = values.name.trim()
    const parsedLevel = Number.parseInt(values.level.trim(), 10)

    try {
      await updateDormitory(
        dormitory.id,
        {
          name: trimmedName,
          level: parsedLevel,
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      toast.success(
        `Detail asrama "${trimmedName}" (Level ${parsedLevel}) berhasil diperbarui.`,
      )
      await onRefreshStructure(true)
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

  const handleDetachTrack = async () => {
    if (isMutating || !selectedTrack) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      await detachTrackFromDormitory(
        dormitory.id,
        selectedTrack.id,
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      setConfirmDetachTrack(false)
      onSelectTrackId('')
      toast.success(
        `Fan "${selectedTrack.name}" berhasil dilepas dari ${dormitory.name}.`,
      )
      await onRefreshStructure()
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) return
      setConfirmDetachTrack(false)
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        const message =
          error.status === 409
            ? 'Hubungan fan tidak dapat dilepas karena masih memiliki kelas pada asrama ini (termasuk kelas nonaktif) untuk menjaga akses terhadap riwayat santri.'
            : error.message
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
    <div className="space-y-5">
      <AcademicFeedbackAlert feedback={feedback} />

      {canEdit && (
        <Card className="shadow-xs">
          <CardHeader className="border-b border-border/70">
            <div className="flex items-center gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Building2 aria-hidden="true" size={18} />
              </div>
              <div>
                <CardTitle className="text-base">Pengaturan Asrama</CardTitle>
                <CardDescription>
                  Ubah nama atau urutan level asrama. Kelompok Putra/Putri tidak
                  dapat diubah setelah dibuat.
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="pt-4">
            <form
              onSubmit={(e) => {
                void dormForm.handleSubmit(submitDormitory)(e)
              }}
              noValidate
              className="space-y-1.5"
            >
              <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                <div className="flex flex-1 flex-col gap-1.5">
                  <Label htmlFor="edit-dorm-name">Nama Asrama</Label>
                  <Input
                    id="edit-dorm-name"
                    type="text"
                    disabled={isMutating}
                    aria-invalid={Boolean(dormForm.formState.errors.name)}
                    {...dormForm.register('name')}
                  />
                </div>

                <div className="flex w-full flex-col gap-1.5 sm:w-40">
                  <Label htmlFor="edit-dorm-level">Level Jenjang (≥ 1)</Label>
                  <Input
                    id="edit-dorm-level"
                    type="number"
                    min={1}
                    step={1}
                    disabled={isMutating}
                    aria-invalid={Boolean(dormForm.formState.errors.level)}
                    {...dormForm.register('level')}
                  />
                </div>

                <Button type="submit" disabled={isMutating}>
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

              {(dormForm.formState.errors.name?.message ||
                dormForm.formState.errors.level?.message) && (
                <div className="flex flex-wrap gap-4 text-xs text-destructive">
                  {dormForm.formState.errors.name?.message && (
                    <p>{dormForm.formState.errors.name.message}</p>
                  )}
                  {dormForm.formState.errors.level?.message && (
                    <p>{dormForm.formState.errors.level.message}</p>
                  )}
                </div>
              )}
            </form>
          </CardContent>
        </Card>
      )}

      <Alert className="bg-muted/35">
        <Info aria-hidden="true" />
        <AlertTitle>Data Bersama Lintas Asrama</AlertTitle>
        <AlertDescription>
          Fan, mata pelajaran, dan SKS dapat digunakan bersama oleh beberapa
          asrama. Setiap perubahan data bersama memerlukan hak akses atas{' '}
          <strong>seluruh asrama terkait</strong> dan diverifikasi oleh server.
        </AlertDescription>
      </Alert>

      {canEdit && (
        <>
          <CreateTrackDialog
            open={showCreateTrack}
            dormitoryId={dormitory.id}
            dormitoryName={dormitory.name}
            nextOrder={sortedTracks.length + 1}
            onOpenChange={setShowCreateTrack}
            onSuccess={async (createdTrackId, name) => {
              onSelectTrackId(createdTrackId)
              toast.success(
                `Fan "${name}" dibuat dan dihubungkan ke ${dormitory.name}.`,
              )
              await onRefreshStructure()
            }}
            onUnauthenticated={onUnauthenticated}
          />

          <AttachTrackDialog
            open={showAttachTrack}
            dormitoryId={dormitory.id}
            dormitoryName={dormitory.name}
            nextOrder={sortedTracks.length + 1}
            onOpenChange={setShowAttachTrack}
            onSuccess={async (attachedTrackId, trackName, order) => {
              onSelectTrackId(attachedTrackId)
              toast.success(
                `Fan "${trackName}" dihubungkan ke ${dormitory.name} pada urutan #${order}.`,
              )
              await onRefreshStructure()
            }}
            onUnauthenticated={onUnauthenticated}
          />

          <EditTrackDialog
            open={showEditTrack}
            track={selectedTrack}
            onOpenChange={setShowEditTrack}
            onSuccess={async (name, targetDays) => {
              toast.success(
                `Fan diperbarui menjadi "${name}" (target ${targetDays} hari).`,
              )
              await onRefreshStructure()
            }}
            onUnauthenticated={onUnauthenticated}
          />

          <ReorderTrackDialog
            open={showReorderTrack}
            dormitoryId={dormitory.id}
            dormitoryName={dormitory.name}
            track={selectedTrack}
            onOpenChange={setShowReorderTrack}
            onSuccess={async (trackName, newOrder) => {
              toast.success(
                `Urutan fan "${trackName}" diubah ke #${newOrder}.`,
              )
              await onRefreshStructure()
            }}
            onUnauthenticated={onUnauthenticated}
          />

          <ConfirmDialog
            open={confirmDetachTrack}
            onOpenChange={setConfirmDetachTrack}
            title="Konfirmasi Lepas Hubungan Fan"
            description={
              <>
                Lepas fan <strong>{selectedTrack?.name}</strong> dari{' '}
                <strong>{dormitory.name}</strong>? Pelepasan akan ditolak oleh
                sistem jika masih terdapat kelas pada asrama ini (termasuk kelas
                nonaktif).
              </>
            }
            confirmLabel="Ya, Lepas Fan"
            variant="destructive"
            isPending={isMutating}
            onConfirm={handleDetachTrack}
          />
        </>
      )}

      <Card className="shadow-xs">
        <CardHeader className="border-b border-border/70">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
                <Layers aria-hidden="true" size={18} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Struktur Fan, Kelas, Mapel &amp; SKS</CardTitle>
                  <Badge variant="secondary">{sortedTracks.length} Fan</Badge>
                </div>
                <CardDescription>
                  Pilih fan pada asrama ini untuk mengelola kelas aktif, mata
                  pelajaran, dan versi SKS.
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
                    setShowCreateTrack(true)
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
                    setShowAttachTrack(true)
                  }}
                >
                  <Link2 aria-hidden="true" size={14} />
                  Hubungkan Fan
                </Button>
              </CardAction>
            )}
          </div>
        </CardHeader>

        <CardContent className="pt-4">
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
              <div className="space-y-2 lg:col-span-4">
                <p className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                  Urutan Fan di Asrama
                </p>
                <ul className="space-y-2">
                  {sortedTracks.map((track) => {
                    const isSelected = selectedTrack?.id === track.id
                    const activeClasses = track.classes.filter(
                      (c) => c.active === true,
                    ).length
                    const activeSks = track.sks.filter(
                      (s) => s.deletedAt === null,
                    ).length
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
                          <div className="mt-1.5 flex flex-wrap gap-1.5 text-[11px] text-muted-foreground">
                            <span>
                              {activeClasses}/{track.classes.length} kelas aktif
                            </span>
                            <span>·</span>
                            <span>{track.subjects.length} mapel</span>
                            <span>·</span>
                            <span>{activeSks} SKS aktif</span>
                          </div>
                        </button>
                      </li>
                    )
                  })}
                </ul>
              </div>

              {selectedTrack && (
                <div className="space-y-4 rounded-xl border border-border/80 bg-card p-4 lg:col-span-8">
                  <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-center">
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

                    {canEdit && (
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setFeedback(null)
                            setShowEditTrack(true)
                          }}
                        >
                          <Edit3 aria-hidden="true" size={13} />
                          Ubah Fan
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          onClick={() => {
                            setFeedback(null)
                            setShowReorderTrack(true)
                          }}
                        >
                          <ArrowUpDown aria-hidden="true" size={13} />
                          Urutan
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="text-destructive hover:text-destructive"
                          onClick={() => {
                            setFeedback(null)
                            setConfirmDetachTrack(true)
                          }}
                        >
                          <Unlink aria-hidden="true" size={13} />
                          Lepas
                        </Button>
                      </div>
                    )}
                  </div>

                  <Tabs
                    value={activeSubTab}
                    onValueChange={(next) =>
                      onSelectSubTab(next as TrackSubTab)
                    }
                  >
                    <TabsList
                      aria-label="Detail struktur fan"
                      className="h-auto flex-wrap"
                    >
                      <TabsTrigger value="classes">
                        <GraduationCap
                          aria-hidden="true"
                          className="size-3.5"
                        />
                        Kelas ({selectedTrack.classes.length})
                      </TabsTrigger>
                      <TabsTrigger value="subjects">
                        <BookOpen aria-hidden="true" className="size-3.5" />
                        Mata Pelajaran ({selectedTrack.subjects.length})
                      </TabsTrigger>
                      <TabsTrigger value="sks">
                        <Layers aria-hidden="true" className="size-3.5" />
                        SKS &amp; Versi ({selectedTrack.sks.length})
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>

                  {activeSubTab === 'classes' && (
                    <TrackClassesSection
                      key={`classes-${selectedTrack.id}`}
                      dormitoryId={dormitory.id}
                      trackId={selectedTrack.id}
                      trackName={selectedTrack.name}
                      classes={selectedTrack.classes}
                      canEdit={canEdit}
                      onChanged={async (message) => {
                        setFeedback(null)
                        toast.success(message)
                        await onRefreshStructure()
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
                      onChanged={async (message) => {
                        setFeedback(null)
                        toast.success(message)
                        await onRefreshStructure()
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
                      onChanged={async (message) => {
                        setFeedback(null)
                        toast.success(message)
                        await onRefreshStructure()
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
