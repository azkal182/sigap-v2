import { zodResolver } from '@hookform/resolvers/zod'
import { AlertCircle, Check, Edit3, Info, Loader2, Plus } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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

export interface TrackSubjectsSectionProps {
  trackId: string
  trackName: string
  subjects: AcademicStructureSubject[]
  canEdit: boolean
  onChanged: (toastMessage: string) => Promise<void>
  onUnauthenticated: () => void
}

interface SubjectDialogError {
  title: string
  message: string
  code?: string | null
  requestId?: string | null
}

function SubjectErrorAlert({ error }: { error: SubjectDialogError | null }) {
  if (!error) return null
  return (
    <Alert
      variant="destructive"
      className="border-destructive/30 bg-destructive/5"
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

function CreateSubjectBody({
  trackId,
  trackName,
  onClose,
  onChanged,
  onUnauthenticated,
}: {
  trackId: string
  trackName: string
  onClose: () => void
  onChanged: (toastMessage: string) => Promise<void>
  onUnauthenticated: () => void
}) {
  const [isMutating, setIsMutating] = useState(false)
  const [errorState, setErrorState] = useState<SubjectDialogError | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const form = useForm<SubjectFormValues>({
    resolver: zodResolver(subjectFormSchema),
    defaultValues: { name: '' },
  })

  const submitForm = async (values: SubjectFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setErrorState(null)

    const trimmedName = values.name.trim()
    try {
      await createAcademicSubject(
        trackId,
        { name: trimmedName },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      onClose()
      await onChanged(
        `Mata pelajaran "${trimmedName}" ditambahkan ke fan ${trackName}.`,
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
        const message =
          error.status === 403 || error.status === 404
            ? 'Perubahan mata pelajaran pada fan bersama memerlukan hak akses atas seluruh asrama yang menggunakan fan ini.'
            : error.message
        setErrorState({
          title: 'Gagal Menambahkan Mata Pelajaran',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setErrorState({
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

  return (
    <form
      onSubmit={(e) => {
        void form.handleSubmit(submitForm)(e)
      }}
      noValidate
      className="space-y-4"
    >
      <SubjectErrorAlert error={errorState} />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-subject-name">Nama Mata Pelajaran</Label>
        <Input
          id="new-subject-name"
          placeholder="Contoh: Nahwu Dasar"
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
          Simpan Mata Pelajaran
        </Button>
      </DialogFooter>
    </form>
  )
}

function EditSubjectBody({
  subject,
  onClose,
  onChanged,
  onUnauthenticated,
}: {
  subject: AcademicStructureSubject
  onClose: () => void
  onChanged: (toastMessage: string) => Promise<void>
  onUnauthenticated: () => void
}) {
  const [isMutating, setIsMutating] = useState(false)
  const [errorState, setErrorState] = useState<SubjectDialogError | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const form = useForm<SubjectFormValues>({
    resolver: zodResolver(subjectFormSchema),
    defaultValues: { name: subject.name },
  })

  const submitForm = async (values: SubjectFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setErrorState(null)

    const trimmedName = values.name.trim()
    try {
      await updateAcademicSubject(
        subject.id,
        { name: trimmedName },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      onClose()
      await onChanged(`Nama mata pelajaran diperbarui menjadi "${trimmedName}".`)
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
        const message =
          error.status === 403 || error.status === 404
            ? 'Pengubahan mata pelajaran bersama memerlukan hak akses atas seluruh asrama yang menggunakan fan ini.'
            : error.message
        setErrorState({
          title: 'Gagal Memperbarui Mata Pelajaran',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setErrorState({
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
    <form
      onSubmit={(e) => {
        void form.handleSubmit(submitForm)(e)
      }}
      noValidate
      className="space-y-4"
    >
      <SubjectErrorAlert error={errorState} />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor={`edit-subject-name-${subject.id}`}>
          Nama Mata Pelajaran
        </Label>
        <Input
          id={`edit-subject-name-${subject.id}`}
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
          Simpan
        </Button>
      </DialogFooter>
    </form>
  )
}

export function TrackSubjectsSection({
  trackId,
  trackName,
  subjects,
  canEdit,
  onChanged,
  onUnauthenticated,
}: TrackSubjectsSectionProps) {
  const [showAddDialog, setShowAddDialog] = useState(false)
  const [editingSubject, setEditingSubject] =
    useState<AcademicStructureSubject | null>(null)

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
        {canEdit && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => setShowAddDialog(true)}
          >
            <Plus aria-hidden="true" size={14} />
            Tambah Mata Pelajaran
          </Button>
        )}
      </div>

      <Alert className="bg-muted/35">
        <Info aria-hidden="true" />
        <AlertTitle>Catatan Pengelolaan Mata Pelajaran</AlertTitle>
        <AlertDescription>
          Pemindahan mata pelajaran antar-fan belum tersedia pada backend saat
          ini; perubahan mata pelajaran pada fan bersama memerlukan hak atas
          seluruh asrama terkait.
        </AlertDescription>
      </Alert>

      {canEdit && (
        <>
          <Dialog open={showAddDialog} onOpenChange={setShowAddDialog}>
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Tambah Mata Pelajaran</DialogTitle>
                <DialogDescription>
                  Tambahkan mata pelajaran baru pada fan {trackName}.
                </DialogDescription>
              </DialogHeader>
              {showAddDialog ? (
                <CreateSubjectBody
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
            open={editingSubject !== null}
            onOpenChange={(open) => {
              if (!open) setEditingSubject(null)
            }}
          >
            <DialogContent className="sm:max-w-md">
              <DialogHeader>
                <DialogTitle>Ubah Nama Mata Pelajaran</DialogTitle>
                <DialogDescription>
                  Perubahan nama berlaku untuk seluruh asrama yang memakai fan{' '}
                  {trackName}.
                </DialogDescription>
              </DialogHeader>
              {editingSubject ? (
                <EditSubjectBody
                  subject={editingSubject}
                  onClose={() => setEditingSubject(null)}
                  onChanged={onChanged}
                  onUnauthenticated={onUnauthenticated}
                />
              ) : null}
            </DialogContent>
          </Dialog>
        </>
      )}

      {subjects.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center text-xs text-muted-foreground">
          Belum ada mata pelajaran pada fan ini.
        </div>
      ) : (
        <ul className="space-y-2">
          {subjects.map((subject) => (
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
                  size="sm"
                  variant="outline"
                  onClick={() => setEditingSubject(subject)}
                >
                  <Edit3 aria-hidden="true" size={13} />
                  Ubah Nama
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}
