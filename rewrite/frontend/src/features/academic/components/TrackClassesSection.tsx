import { zodResolver } from '@hookform/resolvers/zod'
import { Check, Edit3, Loader2, Plus, UserCheck, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ClassHomeroomManager } from '@/features/teaching'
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
import {
  AcademicFeedbackAlert,
  type AcademicMutationFeedback,
} from './AcademicFeedbackAlert'

export interface TrackClassesSectionProps {
  dormitoryId: string
  trackId: string
  trackName: string
  classes: AcademicStructureClass[]
  canEdit: boolean
  onChanged: (feedback: AcademicMutationFeedback) => Promise<void>
  onUnauthenticated: () => void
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

export function TrackClassesSection({
  dormitoryId,
  trackId,
  trackName,
  classes,
  canEdit,
  onChanged,
  onUnauthenticated,
}: TrackClassesSectionProps) {
  const [editingClassId, setEditingClassId] = useState<string | null>(null)
  const [homeroomClassId, setHomeroomClassId] = useState<string | null>(null)
  const [showAddForm, setShowAddForm] = useState(false)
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

  const createForm = useForm<CreateClassFormValues>({
    resolver: zodResolver(createClassFormSchema),
    defaultValues: { name: '', teacherName: '' },
  })

  const editForm = useForm<UpdateClassFormValues>({
    resolver: zodResolver(updateClassFormSchema),
    defaultValues: { name: '', teacherName: '', active: true },
  })

  const editActiveValue =
    useWatch({ control: editForm.control, name: 'active' }) ?? true

  const startEdit = (cls: AcademicStructureClass) => {
    setFeedback(null)
    setShowAddForm(false)
    setEditingClassId(cls.id)
    editForm.reset({
      name: cls.name,
      teacherName: cls.teacherName ?? '',
      active: cls.active === true,
    })
  }

  const handleCreate = async (values: CreateClassFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await createAcademicClass(
        dormitoryId,
        {
          name: values.name.trim(),
          trackId,
          teacherName:
            values.teacherName.trim().length > 0
              ? values.teacherName.trim()
              : null,
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      createForm.reset({ name: '', teacherName: '' })
      setShowAddForm(false)
      await onChanged({
        kind: 'success',
        title: 'Kelas Baru Berhasil Ditambahkan',
        message: `Kelas "${values.name.trim()}" pada fan ${trackName} berhasil disimpan dengan status Aktif.`,
        requestId: response.meta.requestId || null,
      })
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
          title: 'Gagal Menambahkan Kelas',
          message: error.message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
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

  const handleUpdate = async (values: UpdateClassFormValues) => {
    if (isMutating || !editingClassId) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await updateAcademicClass(
        editingClassId,
        {
          name: values.name.trim(),
          teacherName:
            values.teacherName.trim().length > 0
              ? values.teacherName.trim()
              : null,
          active: values.active,
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      setEditingClassId(null)
      await onChanged({
        kind: 'success',
        title: 'Kelas Berhasil Diperbarui',
        message: `Kelas "${values.name.trim()}" diperbarui (${values.active ? 'Aktif' : 'Nonaktif'}).`,
        requestId: response.meta.requestId || null,
      })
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
            ? 'Kelas tidak dapat dinonaktifkan karena masih memiliki santri aktif atau riwayat belajar yang masih berstatus STUDYING.'
            : error.message
        setFeedback({
          kind: error.status === 409 ? 'warning' : 'error',
          title:
            error.status === 409
              ? 'Penonaktifan Kelas Ditolak'
              : 'Gagal Memperbarui Kelas',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-foreground">
            Daftar Kelas ({classes.length})
          </h4>
          <p className="text-xs text-muted-foreground">
            Hanya kelas berstatus <strong>Aktif</strong> yang dapat dipilih
            sebagai tujuan penempatan, reaktivasi, atau perpindahan santri.
          </p>
        </div>
        {canEdit && !showAddForm && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setFeedback(null)
              setEditingClassId(null)
              setShowAddForm(true)
            }}
          >
            <Plus aria-hidden="true" size={14} />
            Tambah Kelas
          </Button>
        )}
      </div>

      <AcademicFeedbackAlert feedback={feedback} />

      {showAddForm && canEdit && (
        <form
          onSubmit={(e) => void createForm.handleSubmit(handleCreate)(e)}
          noValidate
          className="space-y-3 rounded-xl border border-primary/30 bg-muted/20 p-4"
        >
          <div className="flex items-center justify-between">
            <h5 className="text-xs font-semibold text-foreground">
              Tambah Kelas Baru di {trackName}
            </h5>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="Tutup form tambah kelas"
              onClick={() => setShowAddForm(false)}
              disabled={isMutating}
            >
              <X aria-hidden="true" size={13} />
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="new-class-name">Nama Kelas</Label>
              <Input
                id="new-class-name"
                type="text"
                placeholder="Contoh: Kelas 1B"
                className="bg-background"
                disabled={isMutating}
                {...createForm.register('name')}
              />
              {createForm.formState.errors.name?.message && (
                <p className="text-xs font-medium text-destructive">
                  {createForm.formState.errors.name.message}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-class-teacher">
                Wali Kelas (Teks, Opsional)
              </Label>
              <Input
                id="new-class-teacher"
                type="text"
                placeholder="Contoh: Ustadz Ahmad"
                className="bg-background"
                disabled={isMutating}
                {...createForm.register('teacherName')}
              />
              {createForm.formState.errors.teacherName?.message && (
                <p className="text-xs font-medium text-destructive">
                  {createForm.formState.errors.teacherName.message}
                </p>
              )}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => setShowAddForm(false)}
              disabled={isMutating}
            >
              Batal
            </Button>
            <Button type="submit" size="xs" disabled={isMutating}>
              {isMutating ? (
                <>
                  <Loader2
                    aria-hidden="true"
                    size={12}
                    className="animate-spin"
                  />
                  Menyimpan…
                </>
              ) : (
                'Simpan Kelas'
              )}
            </Button>
          </div>
        </form>
      )}

      {classes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center text-xs text-muted-foreground">
          Belum ada kelas terdaftar untuk fan ini pada asrama ini.
        </div>
      ) : (
        <ul className="space-y-2.5">
          {classes.map((cls) => {
            const isEditing = editingClassId === cls.id
            if (isEditing) {
              return (
                <li
                  key={cls.id}
                  className="rounded-xl border border-primary/40 bg-muted/25 p-4"
                >
                  <form
                    onSubmit={(e) =>
                      void editForm.handleSubmit(handleUpdate)(e)
                    }
                    noValidate
                    className="space-y-3"
                  >
                    <div className="grid gap-3 sm:grid-cols-3">
                      <div className="space-y-1.5">
                        <Label htmlFor={`edit-class-name-${cls.id}`}>
                          Nama Kelas
                        </Label>
                        <Input
                          id={`edit-class-name-${cls.id}`}
                          type="text"
                          className="bg-background"
                          disabled={isMutating}
                          {...editForm.register('name')}
                        />
                        {editForm.formState.errors.name?.message && (
                          <p className="text-xs font-medium text-destructive">
                            {editForm.formState.errors.name.message}
                          </p>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor={`edit-class-teacher-${cls.id}`}>
                          Wali Kelas (Teks)
                        </Label>
                        <Input
                          id={`edit-class-teacher-${cls.id}`}
                          type="text"
                          placeholder="Kosongkan jika belum ada"
                          className="bg-background"
                          disabled={isMutating}
                          {...editForm.register('teacherName')}
                        />
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor={`edit-class-active-${cls.id}`}>
                          Status Kelas
                        </Label>
                        <Select
                          value={editActiveValue ? 'active' : 'inactive'}
                          onValueChange={(val) => {
                            if (val === 'active' || val === 'inactive') {
                              editForm.setValue('active', val === 'active', {
                                shouldValidate: true,
                              })
                            }
                          }}
                          disabled={isMutating}
                        >
                          <SelectTrigger
                            id={`edit-class-active-${cls.id}`}
                            className="w-full bg-background"
                          >
                            <SelectValue>
                              {editActiveValue ? 'Aktif' : 'Nonaktif'}
                            </SelectValue>
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="active">Aktif</SelectItem>
                            <SelectItem value="inactive">Nonaktif</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>
                    </div>

                    <div className="flex justify-end gap-2">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={isMutating}
                        onClick={() => setEditingClassId(null)}
                      >
                        Batal
                      </Button>
                      <Button type="submit" size="xs" disabled={isMutating}>
                        {isMutating ? (
                          <>
                            <Loader2
                              aria-hidden="true"
                              size={12}
                              className="animate-spin"
                            />
                            Menyimpan…
                          </>
                        ) : (
                          <>
                            <Check aria-hidden="true" size={12} />
                            Simpan Perubahan
                          </>
                        )}
                      </Button>
                    </div>
                  </form>
                </li>
              )
            }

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
                      Wali kelas (teks): {cls.teacherName ?? 'Belum diisi'}
                    </p>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <Button
                      type="button"
                      size="xs"
                      variant={isHomeroomOpen ? 'secondary' : 'outline'}
                      onClick={() =>
                        setHomeroomClassId((prev) =>
                          prev === cls.id ? null : cls.id,
                        )
                      }
                    >
                      <UserCheck aria-hidden="true" size={12} />
                      {isHomeroomOpen ? 'Tutup Wali Kelas' : 'Wali Kelas'}
                    </Button>
                    {canEdit && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => {
                          setHomeroomClassId(null)
                          startEdit(cls)
                        }}
                      >
                        <Edit3 aria-hidden="true" size={12} />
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
