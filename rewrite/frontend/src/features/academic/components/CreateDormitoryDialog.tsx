import { zodResolver } from '@hookform/resolvers/zod'
import { AlertCircle, Loader2 } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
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
import { createDormitory, type AcademicGroupScope } from '../api/academic'
import {
  ACADEMIC_GROUP_LABELS,
  createDormitoryFormSchema,
  type CreateDormitoryFormValues,
} from '../schemas/academic-schemas'
import type { AcademicMutationFeedback } from './AcademicFeedbackAlert'

export interface CreatedDormitoryInfo {
  id: string
  name: string
  groupScope: AcademicGroupScope
  feedback: AcademicMutationFeedback
}

export interface CreateDormitoryDialogProps {
  open: boolean
  availableGroups: AcademicGroupScope[]
  onOpenChange: (open: boolean) => void
  onCreated: (created: CreatedDormitoryInfo) => Promise<void>
  onUnauthenticated: () => void
}

function CreateDormitoryDialogBody({
  availableGroups,
  onClose,
  onCreated,
  onUnauthenticated,
}: {
  availableGroups: AcademicGroupScope[]
  onClose: () => void
  onCreated: (created: CreatedDormitoryInfo) => Promise<void>
  onUnauthenticated: () => void
}) {
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [submitError, setSubmitError] = useState<{
    message: string
    code?: string | null
    requestId?: string | null
  } | null>(null)

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  const defaultGroup: AcademicGroupScope = availableGroups[0] ?? 'PUTRA'

  const form = useForm<CreateDormitoryFormValues>({
    resolver: zodResolver(createDormitoryFormSchema),
    defaultValues: {
      name: '',
      groupScope: defaultGroup,
      level: '1',
    },
  })

  const selectedGroupScope =
    useWatch({ control: form.control, name: 'groupScope' }) ?? defaultGroup

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const submitDormitory = async (values: CreateDormitoryFormValues) => {
    if (isSubmitting) {
      return
    }
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsSubmitting(true)
    setSubmitError(null)

    const trimmedName = values.name.trim()

    try {
      const response = await createDormitory(
        {
          name: trimmedName,
          groupScope: values.groupScope,
          level: Number.parseInt(values.level.trim(), 10),
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) {
        return
      }
      const feedback: AcademicMutationFeedback = {
        kind: 'success',
        title: 'Asrama Baru Berhasil Ditambahkan',
        message: `Asrama "${trimmedName}" (${ACADEMIC_GROUP_LABELS[values.groupScope]}) sudah disimpan. Anda dapat langsung membuka strukturnya untuk menambahkan fan dan kelas.`,
        requestId: response.meta.requestId || null,
      }
      onClose()
      await onCreated({
        id: response.data.id,
        name: trimmedName,
        groupScope: values.groupScope,
        feedback,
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
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onClose()
          onUnauthenticated()
          return
        }
        const message =
          error.status === 403
            ? 'Pembuatan asrama baru hanya dapat dilakukan oleh akun pengelola seluruh asrama.'
            : error.message
        setSubmitError({
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setSubmitError({
          message: 'Terjadi gangguan saat menyimpan asrama baru.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
      }
      if (mountedRef.current) {
        setIsSubmitting(false)
      }
    }
  }

  return (
    <>
      {submitError && (
        <Alert
          variant="destructive"
          className="border-destructive/30 bg-destructive/5"
        >
          <AlertCircle aria-hidden="true" />
          <AlertTitle>
            Gagal Menambahkan Asrama
            {submitError.code ? ` (${submitError.code})` : ''}
          </AlertTitle>
          <AlertDescription>
            <p>{submitError.message}</p>
            {submitError.requestId && (
              <p className="mt-1 font-mono text-xs opacity-90">
                ID permintaan: {submitError.requestId}
              </p>
            )}
          </AlertDescription>
        </Alert>
      )}

      <form
        onSubmit={(event) => {
          void form.handleSubmit(submitDormitory)(event)
        }}
        className="space-y-4"
        noValidate
      >
        <div className="space-y-1.5">
          <Label htmlFor="create-dormitory-name">Nama Asrama</Label>
          <Input
            id="create-dormitory-name"
            placeholder="Contoh: Asrama Al-Ikhlas"
            aria-invalid={Boolean(form.formState.errors.name)}
            disabled={isSubmitting}
            {...form.register('name')}
          />
          {form.formState.errors.name && (
            <p className="text-xs text-destructive">
              {form.formState.errors.name.message}
            </p>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="create-dormitory-group">Kelompok</Label>
            <div>
              <Select
                value={selectedGroupScope}
                onValueChange={(value) => {
                  if (value === 'PUTRA' || value === 'PUTRI') {
                    form.setValue('groupScope', value, { shouldValidate: true })
                  }
                }}
                disabled={isSubmitting}
              >
                <SelectTrigger id="create-dormitory-group" className="w-full">
                  <SelectValue>
                    {ACADEMIC_GROUP_LABELS[selectedGroupScope]}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  {availableGroups.map((group) => (
                    <SelectItem key={group} value={group}>
                      {ACADEMIC_GROUP_LABELS[group]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground">
              Tidak dapat diubah setelah disimpan.
            </p>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="create-dormitory-level">Level Jenjang</Label>
            <Input
              id="create-dormitory-level"
              type="number"
              min={1}
              step={1}
              aria-invalid={Boolean(form.formState.errors.level)}
              disabled={isSubmitting}
              {...form.register('level')}
            />
            <p className="text-xs text-muted-foreground">
              Urutan tingkat asrama dalam kelompok (minimal 1).
            </p>
            {form.formState.errors.level && (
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
            {isSubmitting && (
              <Loader2
                aria-hidden="true"
                className="animate-spin"
                size={15}
              />
            )}
            Simpan Asrama
          </Button>
        </DialogFooter>
      </form>
    </>
  )
}

export function CreateDormitoryDialog({
  open,
  availableGroups,
  onOpenChange,
  onCreated,
  onUnauthenticated,
}: CreateDormitoryDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Tambah Asrama Baru</DialogTitle>
          <DialogDescription>
            Masukkan identitas dasar asrama. Kelompok Putra/Putri tidak dapat
            diubah setelah asrama dibuat.
          </DialogDescription>
        </DialogHeader>

        {open ? (
          <CreateDormitoryDialogBody
            availableGroups={availableGroups}
            onClose={() => onOpenChange(false)}
            onCreated={onCreated}
            onUnauthenticated={onUnauthenticated}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  )
}
