import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  Check,
  Edit3,
  Loader2,
  Plus,
  UserCheck,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { useMyAccess } from '@/features/access'
import {
  ClassHomeroomManager,
  TEACHER_VIEW_PERMISSIONS,
  TeacherSearchSelect,
} from '@/features/teaching'
import { ApiClientError } from '@/lib/api-client'
import {
  createAcademicClass,
  updateAcademicClass,
  type AcademicStructureClass,
} from '../api/academic'
import {
  createClassFormSchema,
  updateClassFormSchema,
  type CreateClassFormValues,
  type UpdateClassFormValues,
} from '../schemas/academic-schemas'

export interface TrackClassesSectionProps {
  dormitoryId: string
  trackId: string
  trackName: string
  classes: AcademicStructureClass[]
  canEdit: boolean
  onChanged: (toastMessage: string) => Promise<void>
  onUnauthenticated: () => void
}

type ClassStatusFilter = 'all' | 'active'

interface ClassDialogError {
  kind: 'warning' | 'error'
  title: string
  message: string
  code?: string | null
  requestId?: string | null
}

function ClassDialogErrorAlert({ error }: { error: ClassDialogError | null }) {
  if (!error) return null
  return (
    <Alert
      variant={error.kind === 'warning' ? 'default' : 'destructive'}
      className={
        error.kind === 'warning'
          ? 'border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100'
          : 'border-destructive/30 bg-destructive/5'
      }
    >
      <AlertCircle aria-hidden="true" />
      <AlertTitle>
        {error.title}
        {error.code ? ` (${error.code})` : ''}
      </AlertTitle>
      <AlertDescription>
        <p>{error.message}</p>
        {error.requestId && (
          <p className="mt-1 font-mono text-xs opacity-90">
            ID permintaan: {error.requestId}
          </p>
        )}
      </AlertDescription>
    </Alert>
  )
}

function classStatusBadge(active: boolean | null) {
  if (active === true) {
    return (
      <Badge
        variant="outline"
        className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
      >
        Aktif
      </Badge>
    )
  }
  if (active === false) {
    return <Badge variant="secondary">Nonaktif</Badge>
  }
  return (
    <Badge
      variant="outline"
      className="border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-200"
    >
      Status Belum Ditetapkan (Legacy)
    </Badge>
  )
}

function CreateClassBody({
  dormitoryId,
  trackId,
  trackName,
  onClose,
  onChanged,
  onUnauthenticated,
}: {
  dormitoryId: string
  trackId: string
  trackName: string
  onClose: () => void
  onChanged: (toastMessage: string) => Promise<void>
  onUnauthenticated: () => void
}) {
  const access = useMyAccess()
  const canBrowseTeachers =
    access.status !== 'ready' ||
    access.hasAnyPermission(TEACHER_VIEW_PERMISSIONS)
  const [isMutating, setIsMutating] = useState(false)
  const [errorState, setErrorState] = useState<ClassDialogError | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const form = useForm<CreateClassFormValues>({
    resolver: zodResolver(createClassFormSchema),
    defaultValues: { name: '', teacherName: '', homeroomTeacherId: '' },
  })
  const homeroomTeacherId =
    useWatch({ control: form.control, name: 'homeroomTeacherId' }) ?? ''

  const submitForm = async (values: CreateClassFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setErrorState(null)

    const trimmedName = values.name.trim()
    const selectedTeacherId = values.homeroomTeacherId.trim()
    try {
      await createAcademicClass(
        dormitoryId,
        {
          name: trimmedName,
          trackId,
          teacherName: null,
          ...(canBrowseTeachers
            ? {
                homeroomTeacherId:
                  selectedTeacherId.length > 0 ? selectedTeacherId : null,
              }
            : {}),
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      onClose()
      await onChanged(
        `Kelas "${trimmedName}" di fan ${trackName} berhasil ditambahkan (status Aktif).`,
      )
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
          onClose()
          onUnauthenticated()
          return
        }
        setErrorState({
          kind: error.status === 409 ? 'warning' : 'error',
          title:
            error.status === 409
              ? 'Pemilihan Wali Kelas Ditolak'
              : 'Gagal Menambahkan Kelas',
          message: error.message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setErrorState({
          kind: 'error',
          title: 'Gagal Menambahkan Kelas',
          message: 'Terjadi gangguan saat menyimpan kelas.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsMutating(false)
    }
  }

  return (
    <form
      onSubmit={(e) => {
        void form.handleSubmit(submitForm)(e)
      }}
      noValidate
      className="space-y-4"
    >
      <ClassDialogErrorAlert error={errorState} />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-class-name">Nama Kelas</Label>
        <Input
          id="new-class-name"
          placeholder="Contoh: Kelas 1B"
          aria-invalid={Boolean(form.formState.errors.name)}
          disabled={isMutating}
          {...form.register('name')}
        />
        {form.formState.errors.name?.message && (
          <p className="text-xs text-destructive">
            {form.formState.errors.name.message}
          </p>
        )}
      </div>

      {canBrowseTeachers ? (
        <div className="space-y-1.5">
          <TeacherSearchSelect
            id="new-class-homeroom"
            label="Wali Kelas (Pengajar Aktif, Opsional)"
            value={homeroomTeacherId}
            dormitoryId={dormitoryId}
            activeOnly
            placeholder="Belum ada wali kelas (opsional)"
            emptyLabel="Belum ada pengajar aktif di asrama ini"
            disabled={isMutating}
            errorMessage={form.formState.errors.homeroomTeacherId?.message}
            onChange={(teacherId) => {
              form.setValue('homeroomTeacherId', teacherId, {
                shouldValidate: true,
              })
            }}
            onUnauthenticated={() => {
              onClose()
              onUnauthenticated()
            }}
          />
          <p className="text-xs text-muted-foreground">
            Menampilkan pengajar aktif yang ditugaskan pada asrama ini. Satu
            pengajar hanya dapat menjadi wali kelas aktif pada satu kelas.
          </p>
        </div>
      ) : (
        <Alert className="border-border/80 bg-muted/40">
          <AlertCircle aria-hidden="true" />
          <AlertDescription className="text-xs text-muted-foreground">
            Pemilihan wali kelas saat membuat kelas memerlukan izin lihat data
            pengajar (<code>teaching.teachers.view</code>). Kelas tetap dapat
            dibuat tanpa wali kelas terlebih dahulu.
          </AlertDescription>
        </Alert>
      )}

      <DialogFooter className="pt-2">
        <Button
          type="button"
          variant="outline"
          disabled={isMutating}
          onClick={onClose}
        >
          Batal
        </Button>
        <Button type="submit" disabled={isMutating}>
          {isMutating && (
            <Loader2 aria-hidden="true" size={14} className="animate-spin" />
          )}
          Simpan Kelas
        </Button>
      </DialogFooter>
    </form>
  )
}

function EditClassBody({
  dormitoryId,
  cls,
  onClose,
  onChanged,
  onUnauthenticated,
}: {
  dormitoryId: string
  cls: AcademicStructureClass
  onClose: () => void
  onChanged: (toastMessage: string) => Promise<void>
  onUnauthenticated: () => void
}) {
  const access = useMyAccess()
  const canBrowseTeachers =
    access.status !== 'ready' ||
    access.hasAnyPermission(TEACHER_VIEW_PERMISSIONS)
  const [isMutating, setIsMutating] = useState(false)
  const [errorState, setErrorState] = useState<ClassDialogError | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const form = useForm<UpdateClassFormValues>({
    resolver: zodResolver(updateClassFormSchema),
    defaultValues: {
      name: cls.name,
      teacherName: cls.teacherName ?? '',
      homeroomTeacherId: cls.homeroomTeacherId ?? '',
      active: cls.active === true,
    },
  })

  const activeValue = useWatch({ control: form.control, name: 'active' }) ?? true
  const homeroomTeacherId =
    useWatch({ control: form.control, name: 'homeroomTeacherId' }) ?? ''

  const submitForm = async (values: UpdateClassFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setErrorState(null)

    const trimmedName = values.name.trim()
    const selectedTeacherId = values.homeroomTeacherId.trim()
    try {
      await updateAcademicClass(
        cls.id,
        {
          name: trimmedName,
          teacherName: cls.teacherName ?? null,
          active: values.active,
          ...(canBrowseTeachers
            ? {
                homeroomTeacherId:
                  values.active && selectedTeacherId.length > 0
                    ? selectedTeacherId
                    : null,
              }
            : {}),
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      onClose()
      await onChanged(
        `Kelas "${trimmedName}" diperbarui (${values.active ? 'Aktif' : 'Nonaktif'}).`,
      )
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
          onClose()
          onUnauthenticated()
          return
        }
        const message = error.message
        setErrorState({
          kind: error.status === 409 ? 'warning' : 'error',
          title:
            error.status === 409
              ? values.active
                ? 'Pemilihan Wali Kelas Ditolak'
                : 'Penonaktifan Kelas Ditolak'
              : 'Gagal Memperbarui Kelas',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setErrorState({
          kind: 'error',
          title: 'Gagal Memperbarui Kelas',
          message: 'Terjadi gangguan saat memperbarui kelas.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsMutating(false)
    }
  }

  return (
    <form
      onSubmit={(e) => {
        void form.handleSubmit(submitForm)(e)
      }}
      noValidate
      className="space-y-4"
    >
      <ClassDialogErrorAlert error={errorState} />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`edit-class-name-${cls.id}`}>Nama Kelas</Label>
        <Input
          id={`edit-class-name-${cls.id}`}
          aria-invalid={Boolean(form.formState.errors.name)}
          disabled={isMutating}
          {...form.register('name')}
        />
        {form.formState.errors.name?.message && (
          <p className="text-xs text-destructive">
            {form.formState.errors.name.message}
          </p>
        )}
      </div>

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`edit-class-active-${cls.id}`}>Status Kelas</Label>
        <div>
          <Select
            value={activeValue ? 'active' : 'inactive'}
            onValueChange={(val) => {
              if (val === 'active' || val === 'inactive') {
                const nextActive = val === 'active'
                form.setValue('active', nextActive, {
                  shouldValidate: true,
                })
                if (!nextActive) {
                  form.setValue('homeroomTeacherId', '', {
                    shouldValidate: true,
                  })
                }
              }
            }}
            disabled={isMutating}
          >
            <SelectTrigger id={`edit-class-active-${cls.id}`} className="w-full">
              <SelectValue>{activeValue ? 'Aktif' : 'Nonaktif'}</SelectValue>
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="active">Aktif</SelectItem>
              <SelectItem value="inactive">Nonaktif</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </div>

      {canBrowseTeachers ? (
        <div className="space-y-1.5">
          <TeacherSearchSelect
            id={`edit-class-homeroom-${cls.id}`}
            label="Wali Kelas (Pengajar Aktif, Opsional)"
            value={activeValue ? homeroomTeacherId : ''}
            selectedLabelFallback={cls.homeroomTeacherName}
            dormitoryId={dormitoryId}
            activeOnly
            placeholder="Belum ada wali kelas"
            emptyLabel="Belum ada pengajar aktif di asrama ini"
            disabled={isMutating || !activeValue}
            errorMessage={form.formState.errors.homeroomTeacherId?.message}
            onChange={(teacherId) => {
              form.setValue('homeroomTeacherId', teacherId, {
                shouldValidate: true,
              })
            }}
            onUnauthenticated={() => {
              onClose()
              onUnauthenticated()
            }}
          />
          <p className="text-xs text-muted-foreground">
            {!activeValue
              ? 'Penugasan wali kelas aktif otomatis ditutup saat kelas dinonaktifkan.'
              : cls.teacherName
                ? `Teks arsip legacy: ${cls.teacherName}. Kosongkan pilihan bila ingin melepas wali kelas.`
                : 'Kosongkan pilihan bila kelas belum memiliki wali kelas aktif.'}
          </p>
        </div>
      ) : (
        <Alert className="border-border/80 bg-muted/40">
          <AlertCircle aria-hidden="true" />
          <AlertDescription className="text-xs text-muted-foreground">
            Wali kelas aktif saat ini:{' '}
            <strong>{cls.homeroomTeacherName ?? 'Belum tertaut'}</strong>.
            Mengubah wali kelas memerlukan izin lihat data pengajar.
          </AlertDescription>
        </Alert>
      )}

      <DialogFooter className="pt-2">
        <Button
          type="button"
          variant="outline"
          disabled={isMutating}
          onClick={onClose}
        >
          Batal
        </Button>
        <Button type="submit" disabled={isMutating}>
          {isMutating ? (
            <Loader2 aria-hidden="true" size={14} className="animate-spin" />
          ) : (
            <Check aria-hidden="true" size={14} />
          )}
          Simpan Perubahan
        </Button>
      </DialogFooter>
    </form>
  )
}

export function TrackClassesSection({
  dormitoryId,
  trackId,
  trackName,
  classes,
  canEdit,
  onChanged,
  onUnauthenticated,
}: TrackClassesSectionProps) {
  const [editingClass, setEditingClass] = useState<AcademicStructureClass | null>(
    null,
  )
  const [homeroomClassId, setHomeroomClassId] = useState<string | null>(null)
  const [showAddDialog, setShowAddDialog] = useState(false)
  const [statusFilter, setStatusFilter] = useState<ClassStatusFilter>('all')

  const activeCount = classes.filter((c) => c.active === true).length
  const sortedClasses = [...classes].sort((a, b) => {
    const aActive = a.active === true ? 0 : 1
    const bActive = b.active === true ? 0 : 1
    if (aActive !== bActive) return aActive - bActive
    return a.name.localeCompare(b.name)
  })
  const visibleClasses =
    statusFilter === 'active'
      ? sortedClasses.filter((c) => c.active === true)
      : sortedClasses

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-foreground">
            Daftar Kelas ({classes.length})
          </h4>
          <p className="text-xs text-muted-foreground">
            Hanya kelas berstatus <strong>Aktif</strong> yang dapat dipilih
            sebagai tujuan penempatan atau perpindahan santri.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {classes.length > 0 && activeCount < classes.length && (
            <div className="flex items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant={statusFilter === 'all' ? 'secondary' : 'outline'}
                onClick={() => setStatusFilter('all')}
              >
                Semua ({classes.length})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={statusFilter === 'active' ? 'secondary' : 'outline'}
                onClick={() => setStatusFilter('active')}
              >
                Aktif ({activeCount})
              </Button>
            </div>
          )}

          {canEdit && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setShowAddDialog(true)}
            >
              <Plus aria-hidden="true" size={14} />
              Tambah Kelas
            </Button>
          )}
        </div>
      </div>

      {canEdit && (
        <>
          <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Tambah Kelas Baru</DialogTitle>
                <DialogDescription>
                  Kelas baru akan dibuat dengan status <strong>Aktif</strong>{' '}
                  pada fan {trackName}.
                </DialogDescription>
              </DialogHeader>
              {showAddDialog ? (
                <CreateClassBody
                  dormitoryId={dormitoryId}
                  trackId={trackId}
                  trackName={trackName}
                  onClose={() => setShowAddDialog(false)}
                  onChanged={onChanged}
                  onUnauthenticated={onUnauthenticated}
                />
              ) : null}
            </DialogContent>
          </Dialog>

          <Dialog
            open={editingClass !== null}
            onOpenChange={(open) => {
              if (!open) setEditingClass(null)
            }}
          >
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Ubah Data Kelas</DialogTitle>
                <DialogDescription>
                  Perbarui nama, wali kelas aktif, atau status aktif kelas.
                </DialogDescription>
              </DialogHeader>
              {editingClass ? (
                <EditClassBody
                  dormitoryId={dormitoryId}
                  cls={editingClass}
                  onClose={() => setEditingClass(null)}
                  onChanged={onChanged}
                  onUnauthenticated={onUnauthenticated}
                />
              ) : null}
            </DialogContent>
          </Dialog>
        </>
      )}

      {visibleClasses.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center text-xs text-muted-foreground">
          {statusFilter === 'active'
            ? 'Tidak ada kelas berstatus Aktif untuk fan ini.'
            : 'Belum ada kelas terdaftar untuk fan ini pada asrama ini.'}
        </div>
      ) : (
        <ul className="space-y-2.5">
          {visibleClasses.map((cls) => {
            const isHomeroomOpen = homeroomClassId === cls.id
            return (
              <li
                key={cls.id}
                className="space-y-3 rounded-xl border border-border/80 bg-card p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        {cls.name}
                      </span>
                      {classStatusBadge(cls.active)}
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {cls.homeroomTeacherName ? (
                        <>
                          Wali kelas:{' '}
                          <span className="font-medium text-foreground">
                            {cls.homeroomTeacherName}
                          </span>
                        </>
                      ) : (
                        <>
                          Wali kelas: Belum tertaut pengajar
                          {cls.teacherName
                            ? ` (teks arsip: ${cls.teacherName})`
                            : ''}
                        </>
                      )}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      size="sm"
                      variant={isHomeroomOpen ? 'secondary' : 'outline'}
                      onClick={() =>
                        setHomeroomClassId((prev) =>
                          prev === cls.id ? null : cls.id,
                        )
                      }
                    >
                      <UserCheck aria-hidden="true" size={13} />
                      {isHomeroomOpen ? 'Tutup Wali Kelas' : 'Wali Kelas'}
                    </Button>
                    {canEdit && (
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => setEditingClass(cls)}
                      >
                        <Edit3 aria-hidden="true" size={13} />
                        Ubah Kelas
                      </Button>
                    )}
                  </div>
                </div>

                {isHomeroomOpen && (
                  <ClassHomeroomManager
                    classId={cls.id}
                    className={cls.name}
                    classActive={cls.active}
                    dormitoryId={dormitoryId}
                    canEdit={canEdit}
                    onUnauthenticated={onUnauthenticated}
                  />
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
