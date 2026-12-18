import { zodResolver } from '@hookform/resolvers/zod'
import { AlertCircle, Check, Link2, Loader2, Plus } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ApiClientError } from '@/lib/api-client'
import {
  attachTrackToDormitory,
  createAcademicTrack,
  fetchAvailableDormitoryTracks,
  reorderTrackInDormitory,
  updateAcademicTrack,
  type AcademicStructureTrack,
  type AvailableTrackItem,
} from '../api/academic'
import {
  attachTrackFormSchema,
  createTrackFormSchema,
  reorderTrackFormSchema,
  updateTrackFormSchema,
  type AttachTrackFormValues,
  type CreateTrackFormValues,
  type ReorderTrackFormValues,
  type UpdateTrackFormValues,
} from '../schemas/academic-schemas'

interface DialogErrorState {
  kind: 'error' | 'warning'
  title: string
  message: string
  code?: string | null
  requestId?: string | null
}

function DialogErrorBanner({ error }: { error: DialogErrorState | null }) {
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

function formatTrackOptionLabel(track: AvailableTrackItem): string {
  const details: string[] = []
  if (track.targetDays !== null) {
    details.push(`${track.targetDays} hari`)
  }
  if (track.attachedDormitoryNames.length > 0) {
    details.push(`dipakai di: ${track.attachedDormitoryNames.join(', ')}`)
  } else {
    details.push('belum dipakai asrama')
  }
  return `${track.name} (${details.join(' · ')})`
}

export function CreateTrackDialog({
  open,
  dormitoryId,
  dormitoryName,
  nextOrder,
  onOpenChange,
  onSuccess,
  onUnauthenticated,
}: {
  open: boolean
  dormitoryId: string
  dormitoryName: string
  nextOrder: number
  onOpenChange: (open: boolean) => void
  onSuccess: (createdTrackId: string, name: string) => Promise<void>
  onUnauthenticated: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Buat Fan Baru</DialogTitle>
          <DialogDescription>
            Buat fan kurikulum baru dan hubungkan langsung ke {dormitoryName}.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <CreateTrackBody
            dormitoryId={dormitoryId}
            nextOrder={nextOrder}
            onClose={() => onOpenChange(false)}
            onSuccess={onSuccess}
            onUnauthenticated={onUnauthenticated}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function CreateTrackBody({
  dormitoryId,
  nextOrder,
  onClose,
  onSuccess,
  onUnauthenticated,
}: {
  dormitoryId: string
  nextOrder: number
  onClose: () => void
  onSuccess: (createdTrackId: string, name: string) => Promise<void>
  onUnauthenticated: () => void
}) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorState, setErrorState] = useState<DialogErrorState | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const form = useForm<CreateTrackFormValues>({
    resolver: zodResolver(createTrackFormSchema),
    defaultValues: {
      name: '',
      targetDays: '180',
      level: String(Math.max(1, nextOrder)),
    },
  })

  const submitForm = async (values: CreateTrackFormValues) => {
    if (isSubmitting) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsSubmitting(true)
    setErrorState(null)

    const trimmedName = values.name.trim()
    try {
      const response = await createAcademicTrack(
        dormitoryId,
        {
          name: trimmedName,
          targetDays: Number.parseInt(values.targetDays.trim(), 10),
          level: Number.parseInt(values.level.trim(), 10),
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      onClose()
      await onSuccess(response.data.id, trimmedName)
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
          kind: 'error',
          title: 'Gagal Membuat Fan',
          message: error.message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setErrorState({
          kind: 'error',
          title: 'Gagal Membuat Fan',
          message: 'Terjadi gangguan saat membuat fan baru.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsSubmitting(false)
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
      <DialogErrorBanner error={errorState} />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="create-track-name">Nama Fan</Label>
        <Input
          id="create-track-name"
          placeholder="Contoh: Fan Jurumiyah"
          aria-invalid={Boolean(form.formState.errors.name)}
          disabled={isSubmitting}
          {...form.register('name')}
        />
        {form.formState.errors.name?.message && (
          <p className="text-xs text-destructive">
            {form.formState.errors.name.message}
          </p>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="create-track-days">Target Hari (≥ 0)</Label>
          <Input
            id="create-track-days"
            type="number"
            min={0}
            step={1}
            aria-invalid={Boolean(form.formState.errors.targetDays)}
            disabled={isSubmitting}
            {...form.register('targetDays')}
          />
          {form.formState.errors.targetDays?.message && (
            <p className="text-xs text-destructive">
              {form.formState.errors.targetDays.message}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="create-track-level">Urutan di Asrama (≥ 1)</Label>
          <Input
            id="create-track-level"
            type="number"
            min={1}
            step={1}
            aria-invalid={Boolean(form.formState.errors.level)}
            disabled={isSubmitting}
            {...form.register('level')}
          />
          {form.formState.errors.level?.message && (
            <p className="text-xs text-destructive">
              {form.formState.errors.level.message}
            </p>
          )}
        </div>
      </div>

      <DialogFooter className="pt-2">
        <Button
          type="button"
          variant="outline"
          disabled={isSubmitting}
          onClick={onClose}
        >
          Batal
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? (
            <Loader2 aria-hidden="true" size={14} className="animate-spin" />
          ) : (
            <Plus aria-hidden="true" size={14} />
          )}
          Simpan Fan Baru
        </Button>
      </DialogFooter>
    </form>
  )
}

export function AttachTrackDialog({
  open,
  dormitoryId,
  dormitoryName,
  nextOrder,
  onOpenChange,
  onSuccess,
  onUnauthenticated,
}: {
  open: boolean
  dormitoryId: string
  dormitoryName: string
  nextOrder: number
  onOpenChange: (open: boolean) => void
  onSuccess: (attachedTrackId: string, trackName: string, order: string) => Promise<void>
  onUnauthenticated: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Hubungkan Fan yang Sudah Ada</DialogTitle>
          <DialogDescription>
            Pilih fan yang tersedia dalam cakupan asrama Anda untuk dihubungkan
            ke {dormitoryName}.
          </DialogDescription>
        </DialogHeader>
        {open ? (
          <AttachTrackBody
            dormitoryId={dormitoryId}
            nextOrder={nextOrder}
            onClose={() => onOpenChange(false)}
            onSuccess={onSuccess}
            onUnauthenticated={onUnauthenticated}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

async function resolveAvailableTracks(
  dormitoryId: string,
  signal: AbortSignal,
): Promise<
  | { kind: 'ready'; items: AvailableTrackItem[] }
  | { kind: 'unauthenticated' }
  | { kind: 'error'; error: DialogErrorState }
  | null
> {
  try {
    const response = await fetchAvailableDormitoryTracks(dormitoryId, signal)
    if (signal.aborted) return null
    return { kind: 'ready', items: response.data }
  } catch (error) {
    if (
      signal.aborted ||
      (error instanceof DOMException && error.name === 'AbortError')
    ) {
      return null
    }
    if (error instanceof ApiClientError) {
      if (error.status === 401) {
        return { kind: 'unauthenticated' }
      }
      return {
        kind: 'error',
        error: {
          kind: 'error',
          title: 'Gagal Memuat Daftar Fan',
          message: error.message,
          code: error.code,
          requestId: error.requestId,
        },
      }
    }
    return {
      kind: 'error',
      error: {
        kind: 'error',
        title: 'Gagal Memuat Daftar Fan',
        message: 'Terjadi gangguan saat memuat fan yang tersedia.',
        code: 'SERVICE_UNAVAILABLE',
      },
    }
  }
}

function AttachTrackBody({
  dormitoryId,
  nextOrder,
  onClose,
  onSuccess,
  onUnauthenticated,
}: {
  dormitoryId: string
  nextOrder: number
  onClose: () => void
  onSuccess: (attachedTrackId: string, trackName: string, order: string) => Promise<void>
  onUnauthenticated: () => void
}) {
  const [tracksStatus, setTracksStatus] = useState<'loading' | 'ready' | 'error'>(
    'loading',
  )
  const [availableTracks, setAvailableTracks] = useState<AvailableTrackItem[]>(
    [],
  )
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorState, setErrorState] = useState<DialogErrorState | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  const form = useForm<AttachTrackFormValues>({
    resolver: zodResolver(attachTrackFormSchema),
    defaultValues: {
      trackId: '',
      level: String(Math.max(1, nextOrder)),
    },
  })

  const selectedTrackId =
    useWatch({ control: form.control, name: 'trackId' }) ?? ''
  const selectedTrack = availableTracks.find((t) => t.id === selectedTrackId)

  const applyTracksResult = useCallback(
    (
      result: Awaited<ReturnType<typeof resolveAvailableTracks>>,
      controller: AbortController,
    ) => {
      if (!mountedRef.current || controllerRef.current !== controller) return
      controllerRef.current = null
      if (!result) return
      if (result.kind === 'unauthenticated') {
        onClose()
        onUnauthenticated()
        return
      }
      if (result.kind === 'error') {
        setTracksStatus('error')
        setErrorState(result.error)
        return
      }
      setAvailableTracks(result.items)
      setTracksStatus('ready')
      if (result.items.length > 0 && !form.getValues('trackId')) {
        form.setValue('trackId', result.items[0].id, {
          shouldValidate: false,
        })
      }
    },
    [form, onClose, onUnauthenticated],
  )

  const loadAvailable = () => {
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setTracksStatus('loading')
    setErrorState(null)
    void resolveAvailableTracks(dormitoryId, controller.signal).then(
      (result) => applyTracksResult(result, controller),
    )
  }

  useEffect(() => {
    mountedRef.current = true
    const controller = new AbortController()
    controllerRef.current = controller
    void resolveAvailableTracks(dormitoryId, controller.signal).then(
      (result) => applyTracksResult(result, controller),
    )
    return () => {
      mountedRef.current = false
      controller.abort()
      if (controllerRef.current === controller) {
        controllerRef.current = null
      }
    }
  }, [dormitoryId, applyTracksResult])

  const submitForm = async (values: AttachTrackFormValues) => {
    if (isSubmitting) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsSubmitting(true)
    setErrorState(null)

    try {
      await attachTrackToDormitory(
        dormitoryId,
        values.trackId.trim(),
        { level: Number.parseInt(values.level.trim(), 10) },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      const chosen =
        availableTracks.find((t) => t.id === values.trackId)?.name ?? 'Fan'
      onClose()
      await onSuccess(values.trackId.trim(), chosen, values.level.trim())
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
          error.status === 409
            ? 'Fan sudah terhubung atau urutan fan pada asrama tidak konsisten sehingga memerlukan rekonsiliasi.'
            : error.status === 403 || error.status === 404
              ? 'Fan tidak ditemukan atau Anda tidak memiliki hak atas seluruh asrama yang terkait dengan fan tersebut.'
              : error.message
        setErrorState({
          kind: error.status === 409 ? 'warning' : 'error',
          title: 'Gagal Menghubungkan Fan',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setErrorState({
          kind: 'error',
          title: 'Gagal Menghubungkan Fan',
          message: 'Terjadi gangguan saat menghubungkan fan.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsSubmitting(false)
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
      <DialogErrorBanner error={errorState} />

      {tracksStatus === 'loading' ? (
        <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-muted/30 p-4 text-xs text-muted-foreground">
          <Loader2 aria-hidden="true" size={14} className="animate-spin" />
          Memuat daftar fan yang tersedia dalam cakupan Anda…
        </div>
      ) : tracksStatus === 'ready' && availableTracks.length === 0 ? (
        <div className="rounded-lg border border-dashed border-border bg-muted/20 p-4 text-center text-xs text-muted-foreground">
          Semua fan dalam cakupan Anda sudah terhubung ke asrama ini. Gunakan{' '}
          <strong>Buat Fan Baru</strong> jika ingin menambah kurikulum baru.
        </div>
      ) : tracksStatus === 'ready' ? (
        <div className="grid gap-4 sm:grid-cols-3">
          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="attach-track-select">Pilih Fan</Label>
            <div>
              <Select
                value={selectedTrackId}
                onValueChange={(value) => {
                  if (value) {
                    form.setValue('trackId', value, { shouldValidate: true })
                  }
                }}
                disabled={isSubmitting}
              >
                <SelectTrigger id="attach-track-select" className="w-full">
                  <SelectValue>
                    {selectedTrack
                      ? formatTrackOptionLabel(selectedTrack)
                      : 'Pilih fan tersedia…'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {availableTracks.map((track) => (
                    <SelectItem key={track.id} value={track.id}>
                      {formatTrackOptionLabel(track)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            {form.formState.errors.trackId?.message && (
              <p className="text-xs text-destructive">
                {form.formState.errors.trackId.message}
              </p>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="attach-track-level">Urutan (≥ 1)</Label>
            <Input
              id="attach-track-level"
              type="number"
              min={1}
              step={1}
              aria-invalid={Boolean(form.formState.errors.level)}
              disabled={isSubmitting}
              {...form.register('level')}
            />
            {form.formState.errors.level?.message && (
              <p className="text-xs text-destructive">
                {form.formState.errors.level.message}
              </p>
            )}
          </div>
        </div>
      ) : null}

      <DialogFooter className="pt-2">
        <Button
          type="button"
          variant="outline"
          disabled={isSubmitting}
          onClick={onClose}
        >
          Batal
        </Button>
        {tracksStatus === 'error' ? (
          <Button type="button" onClick={loadAvailable}>
            Muat Ulang
          </Button>
        ) : (
          <Button
            type="submit"
            disabled={
              isSubmitting ||
              tracksStatus !== 'ready' ||
              availableTracks.length === 0
            }
          >
            {isSubmitting ? (
              <Loader2 aria-hidden="true" size={14} className="animate-spin" />
            ) : (
              <Link2 aria-hidden="true" size={14} />
            )}
            Hubungkan Fan
          </Button>
        )}
      </DialogFooter>
    </form>
  )
}

export function EditTrackDialog({
  open,
  track,
  onOpenChange,
  onSuccess,
  onUnauthenticated,
}: {
  open: boolean
  track: AcademicStructureTrack | null
  onOpenChange: (open: boolean) => void
  onSuccess: (name: string, targetDays: string) => Promise<void>
  onUnauthenticated: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Ubah Data Fan</DialogTitle>
          <DialogDescription>
            Perubahan nama dan target hari fan berlaku bagi seluruh asrama yang
            menggunakan fan ini.
          </DialogDescription>
        </DialogHeader>
        {open && track ? (
          <EditTrackBody
            track={track}
            onClose={() => onOpenChange(false)}
            onSuccess={onSuccess}
            onUnauthenticated={onUnauthenticated}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function EditTrackBody({
  track,
  onClose,
  onSuccess,
  onUnauthenticated,
}: {
  track: AcademicStructureTrack
  onClose: () => void
  onSuccess: (name: string, targetDays: string) => Promise<void>
  onUnauthenticated: () => void
}) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorState, setErrorState] = useState<DialogErrorState | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const form = useForm<UpdateTrackFormValues>({
    resolver: zodResolver(updateTrackFormSchema),
    defaultValues: {
      name: track.name,
      targetDays: String(track.targetDays ?? 0),
    },
  })

  const submitForm = async (values: UpdateTrackFormValues) => {
    if (isSubmitting) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsSubmitting(true)
    setErrorState(null)

    const trimmedName = values.name.trim()
    try {
      await updateAcademicTrack(
        track.id,
        {
          name: trimmedName,
          targetDays: Number.parseInt(values.targetDays.trim(), 10),
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      onClose()
      await onSuccess(trimmedName, values.targetDays.trim())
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
            ? 'Perubahan fan bersama memerlukan hak akses atas seluruh asrama yang menggunakan fan ini.'
            : error.message
        setErrorState({
          kind: 'error',
          title: 'Gagal Memperbarui Fan',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setErrorState({
          kind: 'error',
          title: 'Gagal Memperbarui Fan',
          message: 'Terjadi gangguan saat memperbarui fan.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsSubmitting(false)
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
      <DialogErrorBanner error={errorState} />

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor="edit-track-name">Nama Fan</Label>
          <Input
            id="edit-track-name"
            aria-invalid={Boolean(form.formState.errors.name)}
            disabled={isSubmitting}
            {...form.register('name')}
          />
          {form.formState.errors.name?.message && (
            <p className="text-xs text-destructive">
              {form.formState.errors.name.message}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="edit-track-days">Target Hari</Label>
          <Input
            id="edit-track-days"
            type="number"
            min={0}
            step={1}
            aria-invalid={Boolean(form.formState.errors.targetDays)}
            disabled={isSubmitting}
            {...form.register('targetDays')}
          />
          {form.formState.errors.targetDays?.message && (
            <p className="text-xs text-destructive">
              {form.formState.errors.targetDays.message}
            </p>
          )}
        </div>
      </div>

      <DialogFooter className="pt-2">
        <Button
          type="button"
          variant="outline"
          disabled={isSubmitting}
          onClick={onClose}
        >
          Batal
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting ? (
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

export function ReorderTrackDialog({
  open,
  dormitoryId,
  dormitoryName,
  track,
  onOpenChange,
  onSuccess,
  onUnauthenticated,
}: {
  open: boolean
  dormitoryId: string
  dormitoryName: string
  track: AcademicStructureTrack | null
  onOpenChange: (open: boolean) => void
  onSuccess: (trackName: string, newOrder: string) => Promise<void>
  onUnauthenticated: () => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Ubah Urutan Fan</DialogTitle>
          <DialogDescription>
            Atur urutan fan <strong>{track?.name}</strong> di asrama{' '}
            {dormitoryName}.
          </DialogDescription>
        </DialogHeader>
        {open && track ? (
          <ReorderTrackBody
            dormitoryId={dormitoryId}
            track={track}
            onClose={() => onOpenChange(false)}
            onSuccess={onSuccess}
            onUnauthenticated={onUnauthenticated}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}

function ReorderTrackBody({
  dormitoryId,
  track,
  onClose,
  onSuccess,
  onUnauthenticated,
}: {
  dormitoryId: string
  track: AcademicStructureTrack
  onClose: () => void
  onSuccess: (trackName: string, newOrder: string) => Promise<void>
  onUnauthenticated: () => void
}) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorState, setErrorState] = useState<DialogErrorState | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const form = useForm<ReorderTrackFormValues>({
    resolver: zodResolver(reorderTrackFormSchema),
    defaultValues: {
      level: String(track.dormitoryLevel),
    },
  })

  const submitForm = async (values: ReorderTrackFormValues) => {
    if (isSubmitting) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsSubmitting(true)
    setErrorState(null)

    try {
      await reorderTrackInDormitory(
        dormitoryId,
        track.id,
        { level: Number.parseInt(values.level.trim(), 10) },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      onClose()
      await onSuccess(track.name, values.level.trim())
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
          error.status === 409
            ? 'Urutan fan bertabrakan atau tidak konsisten sehingga ditahan untuk rekonsiliasi.'
            : error.message
        setErrorState({
          kind: error.status === 409 ? 'warning' : 'error',
          title: 'Gagal Mengubah Urutan Fan',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setErrorState({
          kind: 'error',
          title: 'Gagal Mengubah Urutan Fan',
          message: 'Terjadi gangguan saat mengubah urutan fan.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsSubmitting(false)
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
      <DialogErrorBanner error={errorState} />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="reorder-track-level">Urutan Baru (≥ 1)</Label>
        <Input
          id="reorder-track-level"
          type="number"
          min={1}
          step={1}
          aria-invalid={Boolean(form.formState.errors.level)}
          disabled={isSubmitting}
          {...form.register('level')}
        />
        {form.formState.errors.level?.message && (
          <p className="text-xs text-destructive">
            {form.formState.errors.level.message}
          </p>
        )}
      </div>

      <DialogFooter className="pt-2">
        <Button
          type="button"
          variant="outline"
          disabled={isSubmitting}
          onClick={onClose}
        >
          Batal
        </Button>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting && (
            <Loader2 aria-hidden="true" size={14} className="animate-spin" />
          )}
          Simpan Urutan
        </Button>
      </DialogFooter>
    </form>
  )
}
