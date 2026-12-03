import { zodResolver } from '@hookform/resolvers/zod'
import { Check, Edit3, Info, Loader2, Plus, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ApiClientError } from '@/lib/api-client'
import {
  createAcademicSubject,
  updateAcademicSubject,
  type AcademicStructureSubject,
} from '../api/academic'
import {
  subjectFormSchema,
  type SubjectFormValues,
} from '../schemas/academic-schemas'
import {
  AcademicFeedbackAlert,
  type AcademicMutationFeedback,
} from './AcademicFeedbackAlert'

export interface TrackSubjectsSectionProps {
  trackId: string
  trackName: string
  subjects: AcademicStructureSubject[]
  canEdit: boolean
  onChanged: (feedback: AcademicMutationFeedback) => Promise<void>
  onUnauthenticated: () => void
}

export function TrackSubjectsSection({
  trackId,
  trackName,
  subjects,
  canEdit,
  onChanged,
  onUnauthenticated,
}: TrackSubjectsSectionProps) {
  const [showAddForm, setShowAddForm] = useState(false)
  const [editingSubjectId, setEditingSubjectId] = useState<string | null>(null)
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

  const createForm = useForm<SubjectFormValues>({
    resolver: zodResolver(subjectFormSchema),
    defaultValues: { name: '' },
  })

  const editForm = useForm<SubjectFormValues>({
    resolver: zodResolver(subjectFormSchema),
    defaultValues: { name: '' },
  })

  const handleCreate = async (values: SubjectFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await createAcademicSubject(
        trackId,
        { name: values.name.trim() },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      createForm.reset({ name: '' })
      setShowAddForm(false)
      await onChanged({
        kind: 'success',
        title: 'Mata Pelajaran Ditambahkan',
        message: `Mata pelajaran "${values.name.trim()}" berhasil ditambahkan ke fan ${trackName}.`,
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
          error.status === 403 || error.status === 404
            ? 'Perubahan mata pelajaran pada fan bersama memerlukan hak akses atas seluruh asrama yang menggunakan fan ini.'
            : error.message
        setFeedback({
          kind: 'error',
          title: 'Gagal Menambahkan Mata Pelajaran',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Menambahkan Mata Pelajaran',
          message: 'Terjadi gangguan saat menyimpan mata pelajaran.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsMutating(false)
    }
  }

  const handleUpdate = async (values: SubjectFormValues) => {
    if (isMutating || !editingSubjectId) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await updateAcademicSubject(
        editingSubjectId,
        { name: values.name.trim() },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      setEditingSubjectId(null)
      await onChanged({
        kind: 'success',
        title: 'Mata Pelajaran Diperbarui',
        message: `Nama mata pelajaran diperbarui menjadi "${values.name.trim()}".`,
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
          error.status === 403 || error.status === 404
            ? 'Pengubahan mata pelajaran bersama memerlukan hak akses atas seluruh asrama yang menggunakan fan ini.'
            : error.message
        setFeedback({
          kind: 'error',
          title: 'Gagal Memperbarui Mata Pelajaran',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Memperbarui Mata Pelajaran',
          message: 'Terjadi gangguan saat memperbarui mata pelajaran.',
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
            Mata Pelajaran ({subjects.length})
          </h4>
          <p className="text-xs text-muted-foreground">
            Mata pelajaran melekat pada fan dan dapat digunakan bersama lintas
            asrama.
          </p>
        </div>
        {canEdit && !showAddForm && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setFeedback(null)
              setEditingSubjectId(null)
              setShowAddForm(true)
            }}
          >
            <Plus aria-hidden="true" size={14} />
            Tambah Mata Pelajaran
          </Button>
        )}
      </div>

      <Alert className="bg-muted/35">
        <Info aria-hidden="true" />
        <AlertTitle>Batas Pengelolaan Mata Pelajaran</AlertTitle>
        <AlertDescription>
          Perubahan mata pelajaran pada fan bersama memerlukan hak atas seluruh
          asrama terkait (diverifikasi server). Pemindahan mata pelajaran
          antar-fan belum tersedia pada backend saat ini.
        </AlertDescription>
      </Alert>

      <AcademicFeedbackAlert feedback={feedback} />

      {showAddForm && canEdit && (
        <form
          onSubmit={(e) => void createForm.handleSubmit(handleCreate)(e)}
          noValidate
          className="space-y-3 rounded-xl border border-primary/30 bg-muted/20 p-4"
        >
          <div className="flex items-center justify-between">
            <h5 className="text-xs font-semibold text-foreground">
              Tambah Mata Pelajaran Baru di {trackName}
            </h5>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="Tutup form tambah mata pelajaran"
              onClick={() => setShowAddForm(false)}
              disabled={isMutating}
            >
              <X aria-hidden="true" size={13} />
            </Button>
          </div>
          <div className="space-y-1.5 sm:max-w-md">
            <Label htmlFor="new-subject-name">Nama Mata Pelajaran</Label>
            <Input
              id="new-subject-name"
              type="text"
              placeholder="Contoh: Nahwu Dasar"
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
                'Simpan Mata Pelajaran'
              )}
            </Button>
          </div>
        </form>
      )}

      {subjects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center text-xs text-muted-foreground">
          Belum ada mata pelajaran pada fan ini.
        </div>
      ) : (
        <ul className="space-y-2">
          {subjects.map((subject) => {
            const isEditing = editingSubjectId === subject.id
            if (isEditing) {
              return (
                <li
                  key={subject.id}
                  className="rounded-xl border border-primary/40 bg-muted/25 p-3.5"
                >
                  <form
                    onSubmit={(e) =>
                      void editForm.handleSubmit(handleUpdate)(e)
                    }
                    noValidate
                    className="flex flex-col gap-3 sm:flex-row sm:items-end"
                  >
                    <div className="flex-1 space-y-1.5">
                      <Label htmlFor={`edit-subject-name-${subject.id}`}>
                        Nama Mata Pelajaran
                      </Label>
                      <Input
                        id={`edit-subject-name-${subject.id}`}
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
                    <div className="flex items-center gap-2">
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={isMutating}
                        onClick={() => setEditingSubjectId(null)}
                      >
                        Batal
                      </Button>
                      <Button type="submit" size="xs" disabled={isMutating}>
                        {isMutating ? (
                          <Loader2
                            aria-hidden="true"
                            size={12}
                            className="animate-spin"
                          />
                        ) : (
                          <Check aria-hidden="true" size={12} />
                        )}
                        Simpan
                      </Button>
                    </div>
                  </form>
                </li>
              )
            }

            return (
              <li
                key={subject.id}
                className="flex items-center justify-between gap-3 rounded-xl border border-border/80 bg-card px-3.5 py-2.5"
              >
                <span className="text-sm font-medium text-foreground">
                  {subject.name}
                </span>
                {canEdit && (
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    onClick={() => {
                      setFeedback(null)
                      setShowAddForm(false)
                      setEditingSubjectId(subject.id)
                      editForm.reset({ name: subject.name })
                    }}
                  >
                    <Edit3 aria-hidden="true" size={12} />
                    Ubah Nama
                  </Button>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
