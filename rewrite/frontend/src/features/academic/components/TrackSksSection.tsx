import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertTriangle,
  Archive,
  Clock,
  GitBranchPlus,
  Info,
  Loader2,
  Plus,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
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
  onChanged: (feedback: AcademicMutationFeedback) => Promise<void>
  onUnauthenticated: () => void
}

export function TrackSksSection({
  trackId,
  trackName,
  sksList,
  canEdit,
  onChanged,
  onUnauthenticated,
}: TrackSksSectionProps) {
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [versionSourceSks, setVersionSourceSks] =
    useState<AcademicStructureSks | null>(null)
  const [confirmArchiveId, setConfirmArchiveId] = useState<string | null>(null)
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

  const createForm = useForm<CreateSksFormValues>({
    resolver: zodResolver(createSksFormSchema),
    defaultValues: {
      name: '',
      passingGrade: '75',
      validFrom: getTodayJakartaDate(),
      validTo: '',
    },
  })

  const versionForm = useForm<CreateSksVersionFormValues>({
    resolver: zodResolver(createSksVersionFormSchema),
    defaultValues: {
      name: '',
      passingGrade: '75',
      validFrom: getTodayJakartaDate(),
    },
  })

  const openVersionForm = (sks: AcademicStructureSks) => {
    setFeedback(null)
    setShowCreateForm(false)
    setConfirmArchiveId(null)
    setVersionSourceSks(sks)
    versionForm.reset({
      name: sks.name,
      passingGrade: String(sks.passingGrade ?? 75),
      validFrom: getTodayJakartaDate(),
    })
  }

  const handleCreate = async (values: CreateSksFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await createAcademicSks(
        trackId,
        {
          name: values.name.trim(),
          passingGrade: Number.parseInt(values.passingGrade.trim(), 10),
          validFrom: values.validFrom,
          validTo:
            values.validTo.trim().length > 0 ? values.validTo.trim() : null,
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      createForm.reset({
        name: '',
        passingGrade: '75',
        validFrom: getTodayJakartaDate(),
        validTo: '',
      })
      setShowCreateForm(false)
      await onChanged({
        kind: 'success',
        title: 'SKS Baru Berhasil Dibuat',
        message: `SKS "${values.name.trim()}" pada fan ${trackName} tersimpan dengan kunci internal stabil.`,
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
            ? 'Pembuatan SKS pada fan bersama memerlukan hak akses atas seluruh asrama terkait.'
            : error.message
        setFeedback({
          kind: 'error',
          title: 'Gagal Membuat SKS',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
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

  const handleCreateVersion = async (values: CreateSksVersionFormValues) => {
    if (isMutating || !versionSourceSks) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await createAcademicSksVersion(
        versionSourceSks.id,
        {
          name: values.name.trim(),
          passingGrade: Number.parseInt(values.passingGrade.trim(), 10),
          validFrom: values.validFrom,
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      setVersionSourceSks(null)
      await onChanged({
        kind: 'success',
        title: 'Versi Baru SKS Berhasil Dibuat',
        message: `Versi baru "${values.name.trim()}" mulai berlaku ${values.validFrom} (WIB); periode versi lama ditutup otomatis.`,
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
            ? 'SKS ini ditahan untuk rekonsiliasi (mis. zona waktu legacy tidak diketahui, interval terbalik, tanggal mulai bertabrakan, atau kunci/relasi bermasalah). Backend belum menyediakan koreksi otomatis untuk SKS yang ditahan.'
            : error.status === 403 || error.status === 404
              ? 'Pembuatan versi SKS bersama memerlukan hak akses atas seluruh asrama terkait.'
              : error.message
        setFeedback({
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
        setFeedback({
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

  const handleArchive = async (sksId: string) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const response = await archiveAcademicSks(sksId, controller.signal)
      if (!mountedRef.current || controllerRef.current !== controller) return
      setConfirmArchiveId(null)
      await onChanged({
        kind: 'success',
        title: 'Versi SKS Diarsipkan',
        message: 'Versi SKS telah ditandai sebagai arsip tanpa menghapus data historis.',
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
      if (mountedRef.current) setIsMutating(false)
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-foreground">
            SKS &amp; Versi Kurikulum ({sksList.length})
          </h4>
          <p className="text-xs text-muted-foreground">
            Menampilkan nilai kelulusan, masa berlaku, status arsip, serta
            penanda interval bermasalah atau zona legacy.
          </p>
        </div>
        {canEdit && !showCreateForm && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => {
              setFeedback(null)
              setVersionSourceSks(null)
              setConfirmArchiveId(null)
              setShowCreateForm(true)
            }}
          >
            <Plus aria-hidden="true" size={14} />
            Buat SKS Baru
          </Button>
        )}
      </div>

      <Alert className="bg-muted/35">
        <Info aria-hidden="true" />
        <AlertTitle>Aturan Versi &amp; Basis Waktu SKS</AlertTitle>
        <AlertDescription>
          Pembuatan versi baru mempertahankan ID versi sebelumnya, menutup
          periode lama, dan mewarisi akhir periodenya. Tanggal bertanda{' '}
          <strong>Zona Tidak Diketahui</strong> (<code>LEGACY_UNKNOWN</code>)
          adalah nilai sumber legacy dan <strong>tidak</strong> ditafsirkan
          sebagai UTC. SKS dengan interval terbalik atau zona legacy ditahan
          untuk rekonsiliasi (koreksi otomatis belum tersedia).
        </AlertDescription>
      </Alert>

      <AcademicFeedbackAlert feedback={feedback} />

      {showCreateForm && canEdit && (
        <form
          onSubmit={(e) => void createForm.handleSubmit(handleCreate)(e)}
          noValidate
          className="space-y-3 rounded-xl border border-primary/30 bg-muted/20 p-4"
        >
          <div className="flex items-center justify-between">
            <h5 className="text-xs font-semibold text-foreground">
              Buat SKS Baru di {trackName}
            </h5>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="Tutup form buat SKS"
              onClick={() => setShowCreateForm(false)}
              disabled={isMutating}
            >
              <X aria-hidden="true" size={13} />
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="new-sks-name">Nama SKS (Min. 3 Karakter)</Label>
              <Input
                id="new-sks-name"
                type="text"
                placeholder="Contoh: SKS Jurumiyah 2026"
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
              <Label htmlFor="new-sks-grade">Nilai Kelulusan (0–100)</Label>
              <Input
                id="new-sks-grade"
                type="number"
                min={0}
                max={100}
                step={1}
                className="bg-background"
                disabled={isMutating}
                {...createForm.register('passingGrade')}
              />
              {createForm.formState.errors.passingGrade?.message && (
                <p className="text-xs font-medium text-destructive">
                  {createForm.formState.errors.passingGrade.message}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="new-sks-valid-from">Berlaku Mulai (WIB)</Label>
              <Input
                id="new-sks-valid-from"
                type="date"
                className="bg-background"
                disabled={isMutating}
                {...createForm.register('validFrom')}
              />
              {createForm.formState.errors.validFrom?.message && (
                <p className="text-xs font-medium text-destructive">
                  {createForm.formState.errors.validFrom.message}
                </p>
              )}
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="new-sks-valid-to">
                Berlaku Sampai (WIB, Opsional)
              </Label>
              <Input
                id="new-sks-valid-to"
                type="date"
                className="bg-background"
                disabled={isMutating}
                {...createForm.register('validTo')}
              />
              {createForm.formState.errors.validTo?.message && (
                <p className="text-xs font-medium text-destructive">
                  {createForm.formState.errors.validTo.message}
                </p>
              )}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => setShowCreateForm(false)}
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
                'Simpan SKS'
              )}
            </Button>
          </div>
        </form>
      )}

      {versionSourceSks && canEdit && (
        <form
          onSubmit={(e) =>
            void versionForm.handleSubmit(handleCreateVersion)(e)
          }
          noValidate
          className="space-y-3 rounded-xl border border-primary/40 bg-primary/5 p-4"
        >
          <div className="flex items-center justify-between">
            <div>
              <h5 className="text-xs font-semibold text-foreground">
                Buat Versi Baru dari: {versionSourceSks.name}
              </h5>
              <p className="text-[11px] text-muted-foreground">
                Periode versi sebelumnya akan ditutup otomatis; tanggal berakhir
                diwarisi ke versi baru.
              </p>
            </div>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              aria-label="Tutup form versi baru SKS"
              onClick={() => setVersionSourceSks(null)}
              disabled={isMutating}
            >
              <X aria-hidden="true" size={13} />
            </Button>
          </div>
          <div className="grid gap-3 sm:grid-cols-3">
            <div className="space-y-1.5">
              <Label htmlFor="ver-sks-name">Nama Versi Baru</Label>
              <Input
                id="ver-sks-name"
                type="text"
                className="bg-background"
                disabled={isMutating}
                {...versionForm.register('name')}
              />
              {versionForm.formState.errors.name?.message && (
                <p className="text-xs font-medium text-destructive">
                  {versionForm.formState.errors.name.message}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ver-sks-grade">Nilai Kelulusan (0–100)</Label>
              <Input
                id="ver-sks-grade"
                type="number"
                min={0}
                max={100}
                step={1}
                className="bg-background"
                disabled={isMutating}
                {...versionForm.register('passingGrade')}
              />
              {versionForm.formState.errors.passingGrade?.message && (
                <p className="text-xs font-medium text-destructive">
                  {versionForm.formState.errors.passingGrade.message}
                </p>
              )}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="ver-sks-valid-from">Mulai Berlaku (WIB)</Label>
              <Input
                id="ver-sks-valid-from"
                type="date"
                className="bg-background"
                disabled={isMutating}
                {...versionForm.register('validFrom')}
              />
              {versionForm.formState.errors.validFrom?.message && (
                <p className="text-xs font-medium text-destructive">
                  {versionForm.formState.errors.validFrom.message}
                </p>
              )}
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              size="xs"
              variant="outline"
              onClick={() => setVersionSourceSks(null)}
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
                  Membuat Versi…
                </>
              ) : (
                <>
                  <GitBranchPlus aria-hidden="true" size={12} />
                  Simpan Versi Baru
                </>
              )}
            </Button>
          </div>
        </form>
      )}

      {sksList.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center text-xs text-muted-foreground">
          Belum ada SKS pada fan ini.
        </div>
      ) : (
        <ul className="space-y-3">
          {sksList.map((sks) => {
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
                      {sks.sksKey && (
                        <span className="font-mono text-[11px]">
                          Kunci: {sks.sksKey}
                        </span>
                      )}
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
                        size="xs"
                        variant="outline"
                        disabled={isMutating}
                        onClick={() => openVersionForm(sks)}
                      >
                        <GitBranchPlus aria-hidden="true" size={12} />
                        Versi Baru
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        className="text-destructive hover:text-destructive"
                        disabled={isMutating}
                        onClick={() => {
                          setFeedback(null)
                          setConfirmArchiveId(sks.id)
                        }}
                      >
                        <Archive aria-hidden="true" size={12} />
                        Arsipkan
                      </Button>
                    </div>
                  )}
                </div>

                {confirmArchiveId === sks.id && (
                  <Alert className="border-amber-500/50 bg-amber-500/10">
                    <AlertTriangle
                      aria-hidden="true"
                      className="text-amber-600"
                    />
                    <AlertTitle>Konfirmasi Arsip SKS</AlertTitle>
                    <AlertDescription className="space-y-2.5">
                      <p>
                        Arsipkan versi SKS <strong>{sks.name}</strong>? Data
                        historis tetap dipertahankan dan dicatat ke audit.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          type="button"
                          size="xs"
                          variant="destructive"
                          disabled={isMutating}
                          onClick={() => void handleArchive(sks.id)}
                        >
                          {isMutating ? 'Mengarsipkan…' : 'Ya, Arsipkan SKS'}
                        </Button>
                        <Button
                          type="button"
                          size="xs"
                          variant="outline"
                          disabled={isMutating}
                          onClick={() => setConfirmArchiveId(null)}
                        >
                          Batal
                        </Button>
                      </div>
                    </AlertDescription>
                  </Alert>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </div>
  )
}
