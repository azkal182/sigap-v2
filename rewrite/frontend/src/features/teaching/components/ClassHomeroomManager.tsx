import {
  AlertCircle,
  AlertTriangle,
  Info,
  Loader2,
  RefreshCw,
  UserCheck,
  UserMinus,
} from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { useMyAccess } from '@/features/access'
import { ApiClientError } from '@/lib/api-client'
import {
  assignClassHomeroom,
  closeClassHomeroom,
  fetchClassHomeroom,
  type ClassHomeroomInfo,
} from '../api/teaching'
import {
  formatIsoUtcToJakarta,
  isUncertainMutationError,
  TEACHER_VIEW_PERMISSIONS,
} from '../schemas/teaching-schemas'
import {
  TeachingFeedbackAlert,
  type TeachingMutationFeedback,
} from './TeachingFeedbackAlert'
import { TeacherSearchSelect } from './TeacherSearchSelect'

interface HomeroomLoadResult {
  status: 'ready' | 'error'
  info: ClassHomeroomInfo | null
  errorMsg: string | null
  errorRequestId: string | null
}

async function resolveHomeroomData(
  classId: string,
  signal: AbortSignal,
): Promise<HomeroomLoadResult | 'unauthenticated' | null> {
  try {
    const res = await fetchClassHomeroom(classId, signal)
    if (signal.aborted) return null
    return {
      status: 'ready',
      info: res.data,
      errorMsg: null,
      errorRequestId: null,
    }
  } catch (error) {
    if (
      signal.aborted ||
      (error instanceof DOMException && error.name === 'AbortError')
    ) {
      return null
    }
    if (error instanceof ApiClientError) {
      if (error.status === 401) return 'unauthenticated'
      return {
        status: 'error',
        info: null,
        errorMsg: error.message,
        errorRequestId: error.requestId,
      }
    }
    return {
      status: 'error',
      info: null,
      errorMsg: 'Gagal memuat data wali kelas.',
      errorRequestId: null,
    }
  }
}

export interface ClassHomeroomManagerProps {
  classId: string
  className: string
  classActive: boolean | null
  dormitoryId: string
  canEdit: boolean
  onUnauthenticated: () => void
}

export function ClassHomeroomManager({
  classId,
  className,
  classActive,
  dormitoryId,
  canEdit,
  onUnauthenticated,
}: ClassHomeroomManagerProps) {
  const access = useMyAccess()
  const canBrowseTeachers =
    access.status !== 'ready' ||
    access.hasAnyPermission(TEACHER_VIEW_PERMISSIONS)

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [info, setInfo] = useState<ClassHomeroomInfo | null>(null)
  const [errorMsg, setErrorMsg] = useState<string | null>(null)
  const [errorRequestId, setErrorRequestId] = useState<string | null>(null)

  const [selectedTeacherId, setSelectedTeacherId] = useState('')
  const [selectedTeacherName, setSelectedTeacherName] = useState<string | null>(
    null,
  )
  const [confirmReplace, setConfirmReplace] = useState(false)
  const [confirmClose, setConfirmClose] = useState(false)
  const [isMutating, setIsMutating] = useState(false)
  const [feedback, setFeedback] = useState<TeachingMutationFeedback | null>(
    null,
  )

  const loadControllerRef = useRef<AbortController | null>(null)
  const mutateControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  const applyLoadResult = useCallback(
    (result: HomeroomLoadResult | 'unauthenticated' | null) => {
      if (result === 'unauthenticated') {
        onUnauthenticated()
        return
      }
      if (!result) return
      setStatus(result.status)
      setInfo(result.info)
      setSelectedTeacherId(result.info?.assignment?.teacherId ?? '')
      setSelectedTeacherName(result.info?.assignment?.teacherName ?? null)
      setErrorMsg(result.errorMsg)
      setErrorRequestId(result.errorRequestId)
    },
    [onUnauthenticated],
  )

  const loadHomeroom = useCallback(async () => {
    loadControllerRef.current?.abort()
    const controller = new AbortController()
    loadControllerRef.current = controller
    setStatus('loading')
    setErrorMsg(null)
    setErrorRequestId(null)
    const result = await resolveHomeroomData(classId, controller.signal)
    if (!mountedRef.current || loadControllerRef.current !== controller) return
    applyLoadResult(result)
  }, [classId, applyLoadResult])

  useEffect(() => {
    mountedRef.current = true
    loadControllerRef.current?.abort()
    const controller = new AbortController()
    loadControllerRef.current = controller
    void resolveHomeroomData(classId, controller.signal).then((result) => {
      if (!mountedRef.current || loadControllerRef.current !== controller) {
        return
      }
      applyLoadResult(result)
    })
    return () => {
      mountedRef.current = false
      loadControllerRef.current?.abort()
      mutateControllerRef.current?.abort()
    }
  }, [classId, applyLoadResult])

  const handleAssign = async () => {
    if (isMutating || !selectedTeacherId) return
    mutateControllerRef.current?.abort()
    const controller = new AbortController()
    mutateControllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const res = await assignClassHomeroom(
        classId,
        { teacherId: selectedTeacherId },
        controller.signal,
      )
      if (!mountedRef.current || mutateControllerRef.current !== controller) {
        return
      }
      setConfirmReplace(false)
      setFeedback({
        kind: 'success',
        title: 'Wali Kelas Ditetapkan',
        message: `Wali kelas aktif untuk ${className} berhasil disimpan.`,
        requestId: res.meta.requestId || null,
      })
      await loadHomeroom()
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) return
      setConfirmReplace(false)
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        if (isUncertainMutationError(error.status, error.code)) {
          setFeedback({
            kind: 'warning',
            title: 'Status Penetapan Wali Kelas Belum Dapat Dipastikan',
            message:
              'Koneksi terputus atau melewati batas waktu. Muat ulang data wali kelas sebelum mencoba lagi.',
            code: error.code,
            requestId: error.requestId,
          })
          return
        }
        const message =
          error.status === 409
            ? 'Pengajar yang dipilih sudah menjadi wali kelas aktif di kelas lain. Akhiri penugasan pada kelas tersebut terlebih dahulu.'
            : error.status === 404
              ? 'Kelas tidak aktif atau pengajar tidak aktif / belum ditugaskan pada asrama kelas ini.'
              : error.message
        setFeedback({
          kind: error.status === 409 ? 'warning' : 'error',
          title:
            error.status === 409
              ? 'Pengajar Sudah Menjadi Wali Kelas Lain'
              : 'Gagal Menetapkan Wali Kelas',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'warning',
          title: 'Status Penetapan Wali Kelas Belum Dapat Dipastikan',
          message:
            'Terjadi gangguan komunikasi. Muat ulang data wali kelas sebelum mencoba lagi.',
          code: 'NETWORK_ERROR',
        })
      }
    } finally {
      if (mutateControllerRef.current === controller) {
        mutateControllerRef.current = null
      }
      if (mountedRef.current) setIsMutating(false)
    }
  }

  const handleClose = async () => {
    if (isMutating) return
    mutateControllerRef.current?.abort()
    const controller = new AbortController()
    mutateControllerRef.current = controller
    setIsMutating(true)
    setFeedback(null)

    try {
      const res = await closeClassHomeroom(classId, controller.signal)
      if (!mountedRef.current || mutateControllerRef.current !== controller) {
        return
      }
      setConfirmClose(false)
      setFeedback({
        kind: 'success',
        title: 'Penugasan Wali Kelas Diakhiri',
        message:
          'Penugasan wali kelas aktif telah diakhiri. Riwayat dan nama wali kelas legacy (jika ada) tetap dipertahankan.',
        requestId: res.meta.requestId || null,
      })
      await loadHomeroom()
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) return
      setConfirmClose(false)
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        setFeedback({
          kind: isUncertainMutationError(error.status, error.code)
            ? 'warning'
            : 'error',
          title: 'Gagal Mengakhiri Wali Kelas',
          message: error.message,
          code: error.code,
          requestId: error.requestId,
        })
      }
    } finally {
      if (mutateControllerRef.current === controller) {
        mutateControllerRef.current = null
      }
      if (mountedRef.current) setIsMutating(false)
    }
  }

  if (status === 'loading') {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-border/70 bg-muted/20 p-3 text-xs text-muted-foreground">
        <Loader2 aria-hidden="true" size={14} className="animate-spin" />
        Memuat data wali kelas…
      </div>
    )
  }

  if (status === 'error' || !info) {
    return (
      <Alert
        variant="destructive"
        className="border-destructive/30 bg-destructive/5"
      >
        <AlertCircle aria-hidden="true" />
        <AlertTitle className="flex items-center justify-between gap-2">
          <span>Gagal Memuat Wali Kelas</span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={() => void loadHomeroom()}
          >
            <RefreshCw aria-hidden="true" size={12} />
            Coba lagi
          </Button>
        </AlertTitle>
        <AlertDescription>
          <p>{errorMsg ?? 'Tidak dapat memuat data wali kelas.'}</p>
          {errorRequestId && (
            <p className="mt-1 font-mono text-xs opacity-90">
              ID permintaan: {errorRequestId}
            </p>
          )}
        </AlertDescription>
      </Alert>
    )
  }

  return (
    <div
      aria-label={`Wali kelas ${className}`}
      className="space-y-3 rounded-lg border border-border/80 bg-muted/20 p-3.5"
    >
      <TeachingFeedbackAlert feedback={feedback} />

      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-border/70 bg-card p-3">
          <p className="text-[11px] font-medium text-muted-foreground">
            Wali Kelas Aktif (Tertaut Pengajar)
          </p>
          {info.assignment ? (
            <div className="mt-1 space-y-0.5">
              <p className="text-sm font-semibold text-foreground">
                {info.assignment.teacherName}
              </p>
              <p className="text-[11px] text-muted-foreground">
                Sejak: {formatIsoUtcToJakarta(info.assignment.validFrom)}
              </p>
            </div>
          ) : (
            <p className="mt-1 text-xs text-muted-foreground">
              Belum ada wali kelas tertaut pada kelas ini.
            </p>
          )}
        </div>

        <div className="rounded-lg border border-border/70 bg-card p-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <p className="text-[11px] font-medium text-muted-foreground">
              Nama Wali Kelas Legacy
            </p>
            <Badge variant="outline" className="h-4 px-1 text-[10px]">
              Teks Legacy
            </Badge>
          </div>
          <p className="mt-1 text-sm font-medium text-foreground">
            {info.legacyTeacherName ?? 'Tidak tercatat'}
          </p>
          <p className="mt-0.5 text-[11px] text-muted-foreground">
            Nama teks legacy belum tentu terhubung ke akun pengajar.
          </p>
        </div>
      </div>

      {canEdit && (
        <div className="space-y-3 border-t border-border/60 pt-3">
          {classActive !== true && (
            <p className="text-xs text-amber-700 dark:text-amber-300">
              Penetapan wali kelas baru hanya berlaku untuk kelas berstatus
              Aktif.
            </p>
          )}

          {!canBrowseTeachers ? (
            <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100">
              <Info aria-hidden="true" className="text-amber-600" />
              <AlertTitle>
                Izin Membaca Daftar Pengajar Diperlukan untuk Memilih Wali Kelas
              </AlertTitle>
              <AlertDescription>
                Akun Anda dapat mengubah kelas (<code>dormitory:edit</code>),
                tetapi belum memiliki izin <code>teacher:view</code> atau{' '}
                <code>dormitory.teacher:view</code> untuk memuat pilihan
                pengajar aktif.
              </AlertDescription>
            </Alert>
          ) : (
            <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
              <div className="flex-1">
                <TeacherSearchSelect
                  id={`homeroom-select-${classId}`}
                  label={
                    info.assignment
                      ? 'Ganti Wali Kelas (Pengajar Aktif di Asrama Ini)'
                      : 'Tetapkan Wali Kelas (Pengajar Aktif di Asrama Ini)'
                  }
                  value={selectedTeacherId}
                  selectedLabelFallback={
                    selectedTeacherName ?? info.assignment?.teacherName
                  }
                  dormitoryId={dormitoryId}
                  activeOnly
                  placeholder="Pilih pengajar aktif…"
                  emptyLabel="Tidak ada pengajar aktif di asrama ini"
                  disabled={isMutating || classActive !== true}
                  onChange={(nextId, picked) => {
                    setSelectedTeacherId(nextId)
                    setSelectedTeacherName(picked?.name ?? null)
                    setConfirmReplace(false)
                  }}
                  onUnauthenticated={onUnauthenticated}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="xs"
                  disabled={
                    isMutating ||
                    classActive !== true ||
                    !selectedTeacherId ||
                    selectedTeacherId === info.assignment?.teacherId
                  }
                  onClick={() => {
                    if (info.assignment) {
                      setConfirmReplace(true)
                      setConfirmClose(false)
                    } else {
                      void handleAssign()
                    }
                  }}
                >
                  <UserCheck aria-hidden="true" size={12} />
                  {info.assignment ? 'Ganti Wali Kelas' : 'Tetapkan Wali Kelas'}
                </Button>
              </div>
            </div>
          )}

          {info.assignment && (
            <div className="flex justify-end">
              <Button
                type="button"
                size="xs"
                variant="outline"
                className="text-destructive hover:text-destructive"
                disabled={isMutating}
                onClick={() => {
                  setConfirmClose(true)
                  setConfirmReplace(false)
                }}
              >
                <UserMinus aria-hidden="true" size={12} />
                Akhiri Penugasan
              </Button>
            </div>
          )}

          {confirmReplace && info.assignment && (
            <Alert className="border-amber-500/50 bg-amber-500/10">
              <AlertTriangle aria-hidden="true" className="text-amber-600" />
              <AlertTitle>Konfirmasi Penggantian Wali Kelas</AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  Ganti wali kelas dari{' '}
                  <strong>{info.assignment.teacherName}</strong> ke{' '}
                  <strong>{selectedTeacherName ?? selectedTeacherId}</strong>?
                  Riwayat penugasan lama tetap disimpan.
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="xs"
                    disabled={isMutating}
                    onClick={() => void handleAssign()}
                  >
                    {isMutating ? 'Menyimpan…' : 'Ya, Ganti Wali Kelas'}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={isMutating}
                    onClick={() => setConfirmReplace(false)}
                  >
                    Batal
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}

          {confirmClose && info.assignment && (
            <Alert className="border-amber-500/50 bg-amber-500/10">
              <AlertTriangle aria-hidden="true" className="text-amber-600" />
              <AlertTitle>Konfirmasi Pengakhiran Wali Kelas</AlertTitle>
              <AlertDescription className="space-y-2">
                <p>
                  Akhiri penugasan wali kelas{' '}
                  <strong>{info.assignment.teacherName}</strong> untuk{' '}
                  <strong>{className}</strong>? Nama wali kelas legacy (jika
                  ada) tidak akan dihapus.
                </p>
                <div className="flex gap-2">
                  <Button
                    type="button"
                    size="xs"
                    variant="destructive"
                    disabled={isMutating}
                    onClick={() => void handleClose()}
                  >
                    {isMutating ? 'Mengakhiri…' : 'Ya, Akhiri Penugasan'}
                  </Button>
                  <Button
                    type="button"
                    size="xs"
                    variant="outline"
                    disabled={isMutating}
                    onClick={() => setConfirmClose(false)}
                  >
                    Batal
                  </Button>
                </div>
              </AlertDescription>
            </Alert>
          )}
        </div>
      )}
    </div>
  )
}
