import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  AlertTriangle,
  Archive,
  Clock,
  GitBranchPlus,
  Loader2,
  Plus,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { ConfirmDialog } from '@/components/shared'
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
import { ApiClientError } from '@/lib/api-client'
import {
  archiveAcademicSks,
  createAcademicSks,
  createAcademicSksVersion,
  type AcademicStructureSks,
} from '../api/academic'
import {
  createSksFormSchema,
  createSksVersionFormSchema,
  formatAcademicTime,
  getTodayJakartaDate,
  type CreateSksFormValues,
  type CreateSksVersionFormValues,
} from '../schemas/academic-schemas'
import {
  AcademicFeedbackAlert,
  type AcademicMutationFeedback,
} from './AcademicFeedbackAlert'

export interface TrackSksSectionProps {
  trackId: string
  trackName: string
  sksList: AcademicStructureSks[]
  canEdit: boolean
  onChanged: (toastMessage: string) => Promise<void>
  onUnauthenticated: () => void
}

type SksStatusFilter = 'all' | 'active' | 'archived'

interface SksDialogError {
  kind: 'warning' | 'error'
  title: string
  message: string
  code?: string | null
  requestId?: string | null
}

function SksDialogErrorAlert({ error }: { error: SksDialogError | null }) {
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

function CreateSksBody({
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
  const [errorState, setErrorState] = useState<SksDialogError | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const form = useForm<CreateSksFormValues>({
    resolver: zodResolver(createSksFormSchema),
    defaultValues: {
      name: '',
      passingGrade: '75',
      validFrom: getTodayJakartaDate(),
      validTo: '',
    },
  })

  const submitForm = async (values: CreateSksFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setErrorState(null)

    const trimmedName = values.name.trim()
    try {
      await createAcademicSks(
        trackId,
        {
          name: trimmedName,
          passingGrade: Number.parseInt(values.passingGrade.trim(), 10),
          validFrom: values.validFrom,
          validTo:
            values.validTo.trim().length > 0 ? values.validTo.trim() : null,
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      onClose()
      await onChanged(`SKS "${trimmedName}" berhasil dibuat pada fan ${trackName}.`)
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
            ? 'Pembuatan SKS pada fan bersama memerlukan hak akses atas seluruh asrama terkait.'
            : error.message
        setErrorState({
          kind: 'error',
          title: 'Gagal Membuat SKS',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setErrorState({
          kind: 'error',
          title: 'Gagal Membuat SKS',
          message: 'Terjadi gangguan saat menyimpan SKS.',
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
      <SksDialogErrorAlert error={errorState} />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="new-sks-name">Nama SKS (Min. 3 Karakter)</Label>
        <Input
          id="new-sks-name"
          placeholder="Contoh: SKS Jurumiyah 2026"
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

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="new-sks-grade">Nilai Kelulusan (0–100)</Label>
          <Input
            id="new-sks-grade"
            type="number"
            min={0}
            max={100}
            step={1}
            aria-invalid={Boolean(form.formState.errors.passingGrade)}
            disabled={isMutating}
            {...form.register('passingGrade')}
          />
          {form.formState.errors.passingGrade?.message && (
            <p className="text-xs text-destructive">
              {form.formState.errors.passingGrade.message}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="new-sks-valid-from">Berlaku Mulai (WIB)</Label>
          <Input
            id="new-sks-valid-from"
            type="date"
            aria-invalid={Boolean(form.formState.errors.validFrom)}
            disabled={isMutating}
            {...form.register('validFrom')}
          />
          {form.formState.errors.validFrom?.message && (
            <p className="text-xs text-destructive">
              {form.formState.errors.validFrom.message}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="new-sks-valid-to">
            Berlaku Sampai (Opsional)
          </Label>
          <Input
            id="new-sks-valid-to"
            type="date"
            aria-invalid={Boolean(form.formState.errors.validTo)}
            disabled={isMutating}
            {...form.register('validTo')}
          />
          {form.formState.errors.validTo?.message && (
            <p className="text-xs text-destructive">
              {form.formState.errors.validTo.message}
            </p>
          )}
        </div>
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
          Simpan SKS
        </Button>
      </DialogFooter>
    </form>
  )
}

function CreateSksVersionBody({
  sourceSks,
  onClose,
  onChanged,
  onUnauthenticated,
}: {
  sourceSks: AcademicStructureSks
  onClose: () => void
  onChanged: (toastMessage: string) => Promise<void>
  onUnauthenticated: () => void
}) {
  const [isMutating, setIsMutating] = useState(false)
  const [errorState, setErrorState] = useState<SksDialogError | null>(null)
  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const form = useForm<CreateSksVersionFormValues>({
    resolver: zodResolver(createSksVersionFormSchema),
    defaultValues: {
      name: sourceSks.name,
      passingGrade: String(sourceSks.passingGrade ?? 75),
      validFrom: getTodayJakartaDate(),
    },
  })

  const submitForm = async (values: CreateSksVersionFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setErrorState(null)

    const trimmedName = values.name.trim()
    try {
      await createAcademicSksVersion(
        sourceSks.id,
        {
          name: trimmedName,
          passingGrade: Number.parseInt(values.passingGrade.trim(), 10),
          validFrom: values.validFrom,
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      onClose()
      await onChanged(
        `Versi baru "${trimmedName}" mulai berlaku ${values.validFrom} (WIB).`,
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
          error.status === 409
            ? 'SKS ini ditahan untuk rekonsiliasi (mis. zona waktu legacy tidak diketahui, interval terbalik, tanggal mulai bertabrakan, atau kunci/relasi bermasalah). Backend belum menyediakan koreksi otomatis untuk SKS yang ditahan.'
            : error.status === 403 || error.status === 404
              ? 'Pembuatan versi SKS bersama memerlukan hak akses atas seluruh asrama terkait.'
              : error.message
        setErrorState({
          kind: error.status === 409 ? 'warning' : 'error',
          title:
            error.status === 409
              ? 'SKS Memerlukan Rekonsiliasi'
              : 'Gagal Membuat Versi Baru SKS',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setErrorState({
          kind: 'error',
          title: 'Gagal Membuat Versi Baru SKS',
          message: 'Terjadi gangguan saat membuat versi baru SKS.',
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
      <SksDialogErrorAlert error={errorState} />

      <div className="flex flex-col gap-1.5">
        <Label htmlFor="ver-sks-name">Nama Versi Baru</Label>
        <Input
          id="ver-sks-name"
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

      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ver-sks-grade">Nilai Kelulusan (0–100)</Label>
          <Input
            id="ver-sks-grade"
            type="number"
            min={0}
            max={100}
            step={1}
            aria-invalid={Boolean(form.formState.errors.passingGrade)}
            disabled={isMutating}
            {...form.register('passingGrade')}
          />
          {form.formState.errors.passingGrade?.message && (
            <p className="text-xs text-destructive">
              {form.formState.errors.passingGrade.message}
            </p>
          )}
        </div>

        <div className="flex flex-col gap-1.5">
          <Label htmlFor="ver-sks-valid-from">Mulai Berlaku (WIB)</Label>
          <Input
            id="ver-sks-valid-from"
            type="date"
            aria-invalid={Boolean(form.formState.errors.validFrom)}
            disabled={isMutating}
            {...form.register('validFrom')}
          />
          {form.formState.errors.validFrom?.message && (
            <p className="text-xs text-destructive">
              {form.formState.errors.validFrom.message}
            </p>
          )}
        </div>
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
            <GitBranchPlus aria-hidden="true" size={14} />
          )}
          Simpan Versi Baru
        </Button>
      </DialogFooter>
    </form>
  )
}

export function TrackSksSection({
  trackId,
  trackName,
  sksList,
  canEdit,
  onChanged,
  onUnauthenticated,
}: TrackSksSectionProps) {
  const [showCreateDialog, setShowCreateDialog] = useState(false)
  const [versionSourceSks, setVersionSourceSks] =
    useState<AcademicStructureSks | null>(null)
  const [archiveTargetSks, setArchiveTargetSks] =
    useState<AcademicStructureSks | null>(null)
  const [isArchiving, setIsArchiving] = useState(false)
  const [statusFilter, setStatusFilter] = useState<SksStatusFilter>('all')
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

  const activeCount = sksList.filter((s) => s.deletedAt === null).length
  const archivedCount = sksList.length - activeCount

  const sortedSks = [...sksList].sort((a, b) => {
    const aArchived = a.deletedAt !== null ? 1 : 0
    const bArchived = b.deletedAt !== null ? 1 : 0
    if (aArchived !== bArchived) return aArchived - bArchived
    return a.name.localeCompare(b.name)
  })

  const visibleSks =
    statusFilter === 'active'
      ? sortedSks.filter((s) => s.deletedAt === null)
      : statusFilter === 'archived'
        ? sortedSks.filter((s) => s.deletedAt !== null)
        : sortedSks

  const handleConfirmArchive = async () => {
    if (isArchiving || !archiveTargetSks) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsArchiving(true)
    setFeedback(null)

    try {
      await archiveAcademicSks(archiveTargetSks.id, controller.signal)
      if (!mountedRef.current || controllerRef.current !== controller) return
      const targetName = archiveTargetSks.name
      setArchiveTargetSks(null)
      await onChanged(`SKS "${targetName}" diarsipkan dengan cap waktu WIB.`)
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) return
      setArchiveTargetSks(null)
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        const message =
          error.status === 403 || error.status === 404
            ? 'Pengarsipan SKS bersama memerlukan hak akses atas seluruh asrama terkait.'
            : error.message
        setFeedback({
          kind: 'error',
          title: 'Gagal Mengarsipkan SKS',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Mengarsipkan SKS',
          message: 'Terjadi gangguan saat mengarsipkan SKS.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsArchiving(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-foreground">
            SKS &amp; Riwayat Versi ({sksList.length})
          </h4>
          <p className="text-xs text-muted-foreground">
            Waktu berlabel <strong>ASIA_JAKARTA</strong> dikonversi ke WIB; data{' '}
            <strong>LEGACY_UNKNOWN</strong> tetap ditandai eksplisit.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {sksList.length > 0 && archivedCount > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <Button
                type="button"
                size="sm"
                variant={statusFilter === 'all' ? 'secondary' : 'outline'}
                onClick={() => setStatusFilter('all')}
              >
                Semua ({sksList.length})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={statusFilter === 'active' ? 'secondary' : 'outline'}
                onClick={() => setStatusFilter('active')}
              >
                Aktif ({activeCount})
              </Button>
              <Button
                type="button"
                size="sm"
                variant={statusFilter === 'archived' ? 'secondary' : 'outline'}
                onClick={() => setStatusFilter('archived')}
              >
                Arsip ({archivedCount})
              </Button>
            </div>
          )}

          {canEdit && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                setFeedback(null)
                setShowCreateDialog(true)
              }}
            >
              <Plus aria-hidden="true" size={14} />
              Buat SKS Baru
            </Button>
          )}
        </div>
      </div>

      <AcademicFeedbackAlert feedback={feedback} />

      {canEdit && (
        <>
          <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Buat SKS Baru</DialogTitle>
                <DialogDescription>
                  Tambahkan standar SKS baru untuk fan {trackName}.
                </DialogDescription>
              </DialogHeader>
              {showCreateDialog ? (
                <CreateSksBody
                  trackId={trackId}
                  trackName={trackName}
                  onClose={() => setShowCreateDialog(false)}
                  onChanged={onChanged}
                  onUnauthenticated={onUnauthenticated}
                />
              ) : null}
            </DialogContent>
          </Dialog>

          <Dialog
            open={versionSourceSks !== null}
            onOpenChange={(open) => {
              if (!open) setVersionSourceSks(null)
            }}
          >
            <DialogContent className="sm:max-w-lg">
              <DialogHeader>
                <DialogTitle>Buat Versi Baru SKS</DialogTitle>
                <DialogDescription>
                  Periode versi sebelumnya ({versionSourceSks?.name}) akan
                  ditutup otomatis sehari sebelum tanggal mulai berlaku yang
                  baru.
                </DialogDescription>
              </DialogHeader>
              {versionSourceSks ? (
                <CreateSksVersionBody
                  sourceSks={versionSourceSks}
                  onClose={() => setVersionSourceSks(null)}
                  onChanged={onChanged}
                  onUnauthenticated={onUnauthenticated}
                />
              ) : null}
            </DialogContent>
          </Dialog>

          <ConfirmDialog
            open={archiveTargetSks !== null}
            onOpenChange={(open) => {
              if (!open) setArchiveTargetSks(null)
            }}
            title="Konfirmasi Arsip SKS"
            description={
              <>
                Arsipkan versi SKS <strong>{archiveTargetSks?.name}</strong>?
                Data historis dan nilai ujian santri sebelumnya tetap
                dipertahankan.
              </>
            }
            confirmLabel="Ya, Arsipkan SKS"
            variant="destructive"
            isPending={isArchiving}
            onConfirm={handleConfirmArchive}
          />
        </>
      )}

      {visibleSks.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center text-xs text-muted-foreground">
          {statusFilter === 'active'
            ? 'Tidak ada SKS berstatus Aktif pada fan ini.'
            : 'Belum ada SKS pada fan ini.'}
        </div>
      ) : (
        <ul className="space-y-3">
          {visibleSks.map((sks) => {
            const validFrom = formatAcademicTime(sks.validFrom, sks.timeBasis)
            const validTo = sks.validTo
              ? formatAcademicTime(sks.validTo, sks.timeBasis)
              : null
            const deletedInfo = sks.deletedAt
              ? formatAcademicTime(sks.deletedAt, sks.deletedTimeBasis)
              : null
            const isArchived = sks.deletedAt !== null

            return (
              <li
                key={sks.id}
                className={`space-y-2.5 rounded-xl border p-4 ${
                  sks.invalidInterval
                    ? 'border-destructive/40 bg-destructive/5'
                    : isArchived
                      ? 'border-border/70 bg-muted/25'
                      : 'border-border/80 bg-card'
                }`}
              >
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-start">
                  <div className="min-w-0 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-foreground">
                        {sks.name}
                      </span>
                      {isArchived ? (
                        <Badge variant="secondary">Diarsipkan</Badge>
                      ) : (
                        <Badge
                          variant="outline"
                          className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                        >
                          Aktif
                        </Badge>
                      )}
                      {sks.invalidInterval && (
                        <Badge variant="destructive">
                          <AlertTriangle aria-hidden="true" size={11} />
                          Interval Bermasalah
                        </Badge>
                      )}
                      {validFrom.isLegacyUnknown && (
                        <Badge
                          variant="outline"
                          className="border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-200"
                        >
                          Waktu Sumber (Zona Tidak Diketahui)
                        </Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      <span>
                        Nilai kelulusan:{' '}
                        <strong className="font-mono text-foreground">
                          {sks.passingGrade ?? 'Belum diisi'}
                        </strong>
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Clock aria-hidden="true" size={12} />
                        <span className="font-mono">{validFrom.text}</span>
                        <span>→</span>
                        <span className="font-mono">
                          {validTo ? validTo.text : 'Berlaku terus'}
                        </span>
                      </span>
                    </div>

                    {deletedInfo && (
                      <p className="text-xs text-muted-foreground">
                        Diarsipkan pada:{' '}
                        <span className="font-mono text-foreground">
                          {deletedInfo.text}
                        </span>
                        {deletedInfo.isLegacyUnknown && (
                          <Badge
                            variant="outline"
                            className="ml-2 h-4.5 border-amber-500/50 bg-amber-500/10 px-1.5 text-[10px] text-amber-800 dark:text-amber-200"
                          >
                            Arsip: Zona Tidak Diketahui
                          </Badge>
                        )}
                      </p>
                    )}
                  </div>

                  {canEdit && !isArchived && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={isArchiving}
                        onClick={() => {
                          setFeedback(null)
                          setVersionSourceSks(sks)
                        }}
                      >
                        <GitBranchPlus aria-hidden="true" size={13} />
                        Versi Baru
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        className="text-destructive hover:text-destructive"
                        disabled={isArchiving}
                        onClick={() => {
                          setFeedback(null)
                          setArchiveTargetSks(sks)
                        }}
                      >
                        <Archive aria-hidden="true" size={13} />
                        Arsipkan
                      </Button>
                    </div>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
