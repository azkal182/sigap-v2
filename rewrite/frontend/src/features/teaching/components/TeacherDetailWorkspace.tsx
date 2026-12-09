import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Info,
  Loader2,
  Power,
  Save,
  UserCheck,
  Users,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm } from 'react-hook-form'
import { Link } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import type { AccessDormitory } from '@/features/access'
import { ApiClientError } from '@/lib/api-client'
import {
  assignTeacherSubstitute,
  setTeacherDormitories,
  setTeacherStatus,
  updateTeacher,
  type TeacherItem,
  type TeacherSubstitutePair,
} from '../api/teaching'
import type { TeacherSubstituteReadStatus } from '../hooks/use-teacher-detail'
import {
  formatIsoUtcToJakarta,
  isUncertainMutationError,
  updateTeacherFormSchema,
  type UpdateTeacherFormValues,
} from '../schemas/teaching-schemas'
import {
  TeachingFeedbackAlert,
  type TeachingMutationFeedback,
} from './TeachingFeedbackAlert'
import { TeacherSearchSelect } from './TeacherSearchSelect'

export interface TeacherDetailWorkspaceProps {
  teacher: TeacherItem
  substituteStatus: TeacherSubstituteReadStatus
  substitute: TeacherSubstitutePair | null
  substituteErrorMessage: string | null
  requestId: string | null
  manageableDormitories: AccessDormitory[]
  canEdit: boolean
  isFullScope: boolean
  initialFeedback?: TeachingMutationFeedback | null
  onChanged: (feedback: TeachingMutationFeedback) => Promise<void>
  onUnauthenticated: () => void
}

export function TeacherDetailWorkspace({
  teacher,
  substituteStatus,
  substitute,
  substituteErrorMessage,
  requestId,
  manageableDormitories,
  canEdit,
  isFullScope,
  initialFeedback = null,
  onChanged,
  onUnauthenticated,
}: TeacherDetailWorkspaceProps) {
  const [selectedDormIds, setSelectedDormIds] = useState<string[]>(() =>
    teacher.dormitories.map((d) => d.id),
  )
  const [confirmDeactivate, setConfirmDeactivate] = useState(false)
  const [selectedSubstituteId, setSelectedSubstituteId] = useState<string>(
    substitute?.substituteTeacherId ?? '',
  )
  const [selectedSubstituteName, setSelectedSubstituteName] = useState<
    string | null
  >(substitute?.substituteTeacherName ?? null)
  const [confirmSubstitute, setConfirmSubstitute] = useState(false)

  const [runningAction, setRunningAction] = useState<
    null | 'rename' | 'status' | 'dormitories' | 'substitute'
  >(null)
  const [feedback, setFeedback] = useState<TeachingMutationFeedback | null>(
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

  const isMutating = runningAction !== null

  const renameForm = useForm<UpdateTeacherFormValues>({
    resolver: zodResolver(updateTeacherFormSchema),
    defaultValues: { name: teacher.name },
  })

  const dormOptions = useMemo(() => {
    const map = new Map<string, AccessDormitory>()
    for (const dorm of manageableDormitories) {
      map.set(dorm.id, dorm)
    }
    for (const dorm of teacher.dormitories) {
      if (!map.has(dorm.id)) {
        map.set(dorm.id, dorm)
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name))
  }, [manageableDormitories, teacher.dormitories])

  const handleError = (
    error: unknown,
    title: string,
    conflictMessage?: string,
    notFoundMessage?: string,
  ) => {
    if (error instanceof ApiClientError) {
      if (error.status === 401) {
        onUnauthenticated()
        return
      }
      if (isUncertainMutationError(error.status, error.code)) {
        setFeedback({
          kind: 'warning',
          title: 'Status Perubahan Belum Dapat Dipastikan',
          message:
            'Koneksi terputus atau melewati batas waktu. Muat ulang dan periksa data pengajar terlebih dahulu sebelum mengulang.',
          code: error.code,
          requestId: error.requestId,
        })
        return
      }
      const message =
        error.status === 409 && conflictMessage
          ? conflictMessage
          : error.status === 404 && notFoundMessage
            ? notFoundMessage
            : error.message
      setFeedback({
        kind: error.status === 409 ? 'warning' : 'error',
        title,
        message,
        code: error.code,
        requestId: error.requestId,
      })
      return
    }
    setFeedback({
      kind: 'warning',
      title: 'Status Perubahan Belum Dapat Dipastikan',
      message:
        'Terjadi gangguan komunikasi dengan server. Periksa data pengajar sebelum mencoba lagi.',
      code: 'NETWORK_ERROR',
    })
  }

  const handleRename = async (values: UpdateTeacherFormValues) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setRunningAction('rename')
    setFeedback(null)

    try {
      const res = await updateTeacher(
        teacher.id,
        { name: values.name.trim() },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      await onChanged({
        kind: 'success',
        title: 'Nama Pengajar Diperbarui',
        message: `Nama pengajar diubah menjadi "${values.name.trim()}". Nama sebelumnya tetap tersimpan dalam riwayat.`,
        requestId: res.meta.requestId || null,
      })
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) return
      handleError(error, 'Gagal Mengubah Nama Pengajar')
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setRunningAction(null)
    }
  }

  const handleSetStatus = async (nextActive: boolean) => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setRunningAction('status')
    setFeedback(null)

    try {
      const res = await setTeacherStatus(
        teacher.id,
        { active: nextActive },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      setConfirmDeactivate(false)
      await onChanged({
        kind: 'success',
        title: nextActive ? 'Pengajar Diaktifkan' : 'Pengajar Dinonaktifkan',
        message: nextActive
          ? 'Status pengajar kini Aktif.'
          : 'Pengajar dinonaktifkan tanpa mengubah status akun login.',
        requestId: res.meta.requestId || null,
      })
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) return
      setConfirmDeactivate(false)
      handleError(
        error,
        nextActive ? 'Gagal Mengaktifkan Pengajar' : 'Penonaktifan Pengajar Ditolak',
        'Pengajar tidak dapat dinonaktifkan karena masih memiliki jadwal aktif atau penugasan wali kelas aktif. Alihkan atau akhiri keduanya terlebih dahulu.',
      )
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setRunningAction(null)
    }
  }

  const toggleDorm = (dormId: string) => {
    setSelectedDormIds((prev) =>
      prev.includes(dormId)
        ? prev.filter((item) => item !== dormId)
        : [...prev, dormId],
    )
  }

  const handleSaveDormitories = async () => {
    if (isMutating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setRunningAction('dormitories')
    setFeedback(null)

    try {
      const res = await setTeacherDormitories(
        teacher.id,
        { dormitoryIds: selectedDormIds },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      await onChanged({
        kind: 'success',
        title: 'Penugasan Asrama Mengajar Diperbarui',
        message:
          selectedDormIds.length === 0
            ? 'Seluruh penugasan asrama mengajar telah dikosongkan. Cakupan akses akun tidak berubah.'
            : `Pengajar kini ditugaskan pada ${selectedDormIds.length} asrama. Cakupan akses akun tidak berubah.`,
        requestId: res.meta.requestId || null,
      })
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) return
      handleError(
        error,
        'Gagal Memperbarui Penugasan Asrama',
        'Asrama tidak dapat dilepas karena masih digunakan oleh jadwal aktif atau penugasan wali kelas aktif milik pengajar ini.',
        'Pengajar atau salah satu asrama berada di luar cakupan Anda (pengosongan seluruh asrama memerlukan mode semua asrama dan kedua kelompok).',
      )
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setRunningAction(null)
    }
  }

  const handleAssignSubstitute = async () => {
    if (isMutating || !selectedSubstituteId) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setRunningAction('substitute')
    setFeedback(null)

    try {
      const res = await assignTeacherSubstitute(
        teacher.id,
        { substituteTeacherId: selectedSubstituteId },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      setConfirmSubstitute(false)
      await onChanged({
        kind: 'success',
        title: 'Pengajar Pengganti Ditetapkan',
        message: `Pengajar pengganti aktif telah diperbarui. Pasangan sebelumnya (jika ada) ditutup tanpa dihapus.`,
        requestId: res.meta.requestId || null,
      })
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) return
      setConfirmSubstitute(false)
      handleError(
        error,
        'Gagal Menetapkan Pengajar Pengganti',
        'Pengajar pengganti yang dipilih sudah dipasangkan secara aktif dengan pengajar utama lain.',
        'Pengajar utama atau pengganti tidak aktif atau berada di luar cakupan asrama Anda.',
      )
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setRunningAction(null)
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Link
          to="/teaching/teachers"
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          <ArrowLeft aria-hidden="true" size={14} />
          Kembali ke Daftar Pengajar
        </Link>
      </div>

      <TeachingFeedbackAlert feedback={feedback} />

      {/* Identity & Status Card */}
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <UserCheck aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg font-semibold">
                    {teacher.name}
                  </CardTitle>
                  {teacher.active ? (
                    <Badge
                      variant="outline"
                      className="border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                    >
                      Aktif
                    </Badge>
                  ) : (
                    <Badge variant="secondary">Nonaktif</Badge>
                  )}
                </div>
                <CardDescription className="font-mono text-xs">
                  ID Pengajar: {teacher.id}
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

        <CardContent className="space-y-4 pt-4">
          {canEdit && (
            <form
              onSubmit={(e) => void renameForm.handleSubmit(handleRename)(e)}
              noValidate
              className="flex flex-col gap-3 sm:flex-row sm:items-end"
            >
              <div className="flex-1 space-y-1.5">
                <Label htmlFor="edit-teacher-name">Nama Pengajar</Label>
                <Input
                  id="edit-teacher-name"
                  type="text"
                  disabled={isMutating}
                  {...renameForm.register('name')}
                />
                {renameForm.formState.errors.name?.message && (
                  <p className="text-xs font-medium text-destructive">
                    {renameForm.formState.errors.name.message}
                  </p>
                )}
              </div>
              <Button type="submit" size="sm" disabled={isMutating}>
                {runningAction === 'rename' ? (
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
                    Simpan Nama
                  </>
                )}
              </Button>
            </form>
          )}

          {canEdit && (
            <div className="rounded-xl border border-border/80 bg-muted/20 p-4">
              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div>
                  <p className="text-sm font-medium text-foreground">
                    Status Keaktifan Pengajar
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Mengaktifkan atau menonaktifkan pengajar tidak mengubah
                    status akun login. Penonaktifan ditolak bila masih ada
                    jadwal atau wali kelas aktif.
                  </p>
                </div>
                {teacher.active ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="destructive"
                    disabled={isMutating}
                    onClick={() => setConfirmDeactivate(true)}
                  >
                    <Power aria-hidden="true" size={14} />
                    Nonaktifkan Pengajar
                  </Button>
                ) : (
                  <Button
                    type="button"
                    size="sm"
                    disabled={isMutating}
                    onClick={() => void handleSetStatus(true)}
                  >
                    <Power aria-hidden="true" size={14} />
                    Aktifkan Pengajar
                  </Button>
                )}
              </div>

              {confirmDeactivate && (
                <Alert className="mt-3 border-amber-500/50 bg-amber-500/10">
                  <AlertTriangle
                    aria-hidden="true"
                    className="text-amber-600"
                  />
                  <AlertTitle>Konfirmasi Penonaktifan Pengajar</AlertTitle>
                  <AlertDescription className="space-y-2.5">
                    <p>
                      Nonaktifkan <strong>{teacher.name}</strong>? Akun login
                      tidak otomatis dinonaktifkan. Jika masih ada jadwal atau
                      wali kelas aktif, server akan menolak dengan status 409.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="xs"
                        variant="destructive"
                        disabled={isMutating}
                        onClick={() => void handleSetStatus(false)}
                      >
                        {runningAction === 'status'
                          ? 'Memproses…'
                          : 'Ya, Nonaktifkan'}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={isMutating}
                        onClick={() => setConfirmDeactivate(false)}
                      >
                        Batal
                      </Button>
                    </div>
                  </AlertDescription>
                </Alert>
              )}
            </div>
          )}
        </CardContent>
      </Card>

      {/* Teaching Dormitories Assignment */}
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Building2 aria-hidden="true" size={19} />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle>Asrama Tempat Mengajar</CardTitle>
                <Badge variant="secondary">
                  {teacher.dormitories.length} Asrama
                </Badge>
              </div>
              <CardDescription>
                Penugasan asrama mengajar terpisah dari hak akses akun login.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          <Alert className="bg-muted/35">
            <Info aria-hidden="true" />
            <AlertTitle>Tidak Mengubah Cakupan Akses Akun</AlertTitle>
            <AlertDescription>
              Pengaturan di sini hanya menentukan asrama tempat pengajar dapat
              dijadwalkan atau menjadi wali kelas, dan{' '}
              <strong>tidak mengubah</strong> cakupan kelompok/asrama akun.
              Gunakan{' '}
              <Link
                to="/admin/users"
                className="font-medium text-primary underline underline-offset-4"
              >
                Manajemen Akun
              </Link>{' '}
              untuk mengatur hak akses akun. Asrama yang masih dipakai jadwal
              atau wali kelas aktif tidak dapat dilepas.
            </AlertDescription>
          </Alert>

          {teacher.dormitories.length === 0 && (
            <Alert className="border-amber-500/40 bg-amber-500/10">
              <AlertTriangle aria-hidden="true" className="text-amber-600" />
              <AlertTitle>Belum Ada Penugasan Asrama</AlertTitle>
              <AlertDescription>
                Pengajar ini belum ditugaskan ke asrama mana pun. Tetapkan
                minimal satu asrama agar pengajar dapat dijadwalkan atau menjadi
                wali kelas.
              </AlertDescription>
            </Alert>
          )}

          {canEdit ? (
            <div className="space-y-3">
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {dormOptions.map((dorm) => (
                  <div
                    key={dorm.id}
                    className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs hover:bg-muted/40"
                  >
                    <Checkbox
                      id={`teacher-detail-dorm-${dorm.id}`}
                      checked={selectedDormIds.includes(dorm.id)}
                      disabled={isMutating}
                      onCheckedChange={() => toggleDorm(dorm.id)}
                    />
                    <label
                      htmlFor={`teacher-detail-dorm-${dorm.id}`}
                      className="cursor-pointer truncate font-medium"
                    >
                      {dorm.name}
                    </label>
                    <Badge
                      variant="outline"
                      className="ml-auto h-4 px-1 text-[10px]"
                    >
                      {dorm.groupScope}
                    </Badge>
                  </div>
                ))}
              </div>
              {selectedDormIds.length === 0 && !isFullScope && (
                <p className="text-xs text-amber-700 dark:text-amber-300">
                  Mengosongkan seluruh penugasan asrama memerlukan akun bermode
                  semua asrama dengan kedua kelompok.
                </p>
              )}
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {teacher.dormitories.map((dorm) => (
                <Badge key={dorm.id} variant="outline">
                  {dorm.name} ({dorm.groupScope})
                </Badge>
              ))}
            </div>
          )}
        </CardContent>

        {canEdit && (
          <CardFooter className="flex justify-end border-t border-border/70 pt-4">
            <Button
              type="button"
              size="sm"
              disabled={isMutating}
              onClick={() => void handleSaveDormitories()}
            >
              {runningAction === 'dormitories' ? (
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
                  Simpan Penugasan Asrama
                </>
              )}
            </Button>
          </CardFooter>
        )}
      </Card>

      {/* Substitute Teacher Pair Card */}
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Users aria-hidden="true" size={19} />
            </div>
            <div>
              <CardTitle>Pengajar Pengganti Tetap (1:1)</CardTitle>
              <CardDescription>
                Satu pengajar utama dapat memiliki satu pengganti aktif; satu
                pengganti hanya dapat dipasangkan dengan satu pengajar utama.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          {substituteStatus === 'hidden-scope' ? (
            <Alert className="border-amber-500/40 bg-amber-500/10">
              <Info aria-hidden="true" className="text-amber-600" />
              <AlertTitle>Pasangan Pengganti Di Luar Cakupan Anda</AlertTitle>
              <AlertDescription>
                {substituteErrorMessage ??
                  'Pasangan pengajar pengganti aktif tidak dapat ditampilkan karena asramanya berada di luar cakupan Anda.'}
              </AlertDescription>
            </Alert>
          ) : substituteStatus === 'error' ? (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertTriangle aria-hidden="true" />
              <AlertTitle>Gagal Memuat Pengajar Pengganti</AlertTitle>
              <AlertDescription>
                {substituteErrorMessage ?? 'Gagal memuat pasangan pengganti.'}
              </AlertDescription>
            </Alert>
          ) : substitute ? (
            <div className="rounded-xl border border-primary/30 bg-primary/5 p-4">
              <p className="text-xs font-medium text-muted-foreground">
                Pengajar Pengganti Aktif
              </p>
              <p className="mt-0.5 text-base font-semibold text-foreground">
                {substitute.substituteTeacherName}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Berlaku sejak: {formatIsoUtcToJakarta(substitute.validFrom)}
              </p>
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-6 text-center text-xs text-muted-foreground">
              Belum ada pengajar pengganti aktif untuk pengajar ini.
            </div>
          )}

          {canEdit && (
            <div className="space-y-3 rounded-xl border border-border/80 bg-muted/20 p-4">
              <div className="sm:max-w-md">
                <TeacherSearchSelect
                  id="teacher-substitute-select"
                  label={
                    substitute
                      ? 'Ganti Pengajar Pengganti'
                      : 'Tetapkan Pengajar Pengganti'
                  }
                  value={selectedSubstituteId}
                  selectedLabelFallback={
                    selectedSubstituteName ?? substitute?.substituteTeacherName
                  }
                  activeOnly
                  excludeTeacherId={teacher.id}
                  placeholder="Pilih pengajar pengganti…"
                  emptyLabel="Tidak ada kandidat pengajar aktif"
                  disabled={isMutating}
                  onChange={(nextId, picked) => {
                    setSelectedSubstituteId(nextId)
                    setSelectedSubstituteName(picked?.name ?? null)
                    setConfirmSubstitute(false)
                  }}
                  onUnauthenticated={onUnauthenticated}
                />
              </div>

              {confirmSubstitute ? (
                <Alert className="border-amber-500/50 bg-amber-500/10">
                  <AlertTriangle
                    aria-hidden="true"
                    className="text-amber-600"
                  />
                  <AlertTitle>Konfirmasi Penetapan Pengganti</AlertTitle>
                  <AlertDescription className="space-y-2.5">
                    <p>
                      Tetapkan{' '}
                      <strong>
                        {selectedSubstituteName ?? selectedSubstituteId}
                      </strong>{' '}
                      sebagai pengajar pengganti aktif untuk{' '}
                      <strong>{teacher.name}</strong>? Pasangan sebelumnya (jika
                      ada) akan ditutup dan tetap tersimpan dalam riwayat.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="xs"
                        disabled={isMutating}
                        onClick={() => void handleAssignSubstitute()}
                      >
                        {runningAction === 'substitute'
                          ? 'Menyimpan…'
                          : 'Ya, Tetapkan Pengganti'}
                      </Button>
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={isMutating}
                        onClick={() => setConfirmSubstitute(false)}
                      >
                        Batal
                      </Button>
                    </div>
                  </AlertDescription>
                </Alert>
              ) : (
                <div>
                  <Button
                    type="button"
                    size="sm"
                    disabled={isMutating || !selectedSubstituteId}
                    onClick={() => setConfirmSubstitute(true)}
                  >
                    {substitute ? 'Ganti Pengganti' : 'Tetapkan Pengganti'}
                  </Button>
                </div>
              )}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  )
}
