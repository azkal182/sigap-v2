import { zodResolver } from '@hookform/resolvers/zod'
import {
  ArrowLeft,
  Building2,
  Check,
  Info,
  Loader2,
  Search,
  UserPlus,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ApiClientError } from '@/lib/api-client'
import {
  createStudent,
  searchExternalMembers,
  type ExternalMember,
  type StudentPlacementDormitory,
} from '../api/students'
import { STUDENT_GROUP_LABELS } from '../schemas/student-filters'
import {
  createStudentFormSchema,
  memberSearchFormSchema,
  type CreateStudentFormValues,
  type MemberSearchFormValues,
} from '../schemas/student-mutations'
import { StudentGroupBadge } from './StudentBadges'
import {
  StudentFeedbackAlert,
  type StudentMutationFeedback,
} from './StudentFeedbackAlert'

export interface CreateStudentPanelProps {
  dormitories: StudentPlacementDormitory[]
  canViewStudents: boolean
  initialFeedback?: StudentMutationFeedback | null
  onCreated: (studentId: string, requestId: string | null) => void
  onUnauthenticated: () => void
}

export function CreateStudentPanel({
  dormitories,
  canViewStudents,
  initialFeedback = null,
  onCreated,
  onUnauthenticated,
}: CreateStudentPanelProps) {
  const [searchState, setSearchState] = useState<
    'idle' | 'loading' | 'ready' | 'error'
  >('idle')
  const [members, setMembers] = useState<ExternalMember[]>([])
  const [searchRequestId, setSearchRequestId] = useState<string | null>(null)
  const [searchFeedback, setSearchFeedback] =
    useState<StudentMutationFeedback | null>(null)

  const [selectedMember, setSelectedMember] = useState<ExternalMember | null>(
    null,
  )
  const [createFeedback, setCreateFeedback] =
    useState<StudentMutationFeedback | null>(initialFeedback)
  const [isCreating, setIsCreating] = useState(false)

  const searchControllerRef = useRef<AbortController | null>(null)
  const createControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      searchControllerRef.current?.abort()
      createControllerRef.current?.abort()
    }
  }, [])

  const searchForm = useForm<MemberSearchFormValues>({
    resolver: zodResolver(memberSearchFormSchema),
    defaultValues: { search: '' },
  })

  const createForm = useForm<CreateStudentFormValues>({
    resolver: zodResolver(createStudentFormSchema),
    defaultValues: {
      memberId: '',
      dormitoryId: '',
    },
  })

  const selectedDormitoryId =
    useWatch({ control: createForm.control, name: 'dormitoryId' }) ?? ''

  const matchingDormitories = useMemo(() => {
    if (!selectedMember) {
      return []
    }
    return dormitories.filter(
      (dorm) => dorm.groupScope === selectedMember.groupScope,
    )
  }, [dormitories, selectedMember])

  const selectedDormitoryName = useMemo(
    () =>
      matchingDormitories.find((dorm) => dorm.id === selectedDormitoryId)
        ?.name ?? null,
    [matchingDormitories, selectedDormitoryId],
  )

  const handleSelectMember = (member: ExternalMember) => {
    setSelectedMember(member)
    setCreateFeedback(null)
    createForm.setValue('memberId', member.memberId, { shouldValidate: true })
    const groupDorms = dormitories.filter(
      (dorm) => dorm.groupScope === member.groupScope,
    )
    const defaultDormId = groupDorms.length === 1 ? groupDorms[0].id : ''
    createForm.setValue('dormitoryId', defaultDormId, { shouldValidate: false })
    createForm.clearErrors('dormitoryId')
  }

  const onSearchSubmit = async (values: MemberSearchFormValues) => {
    searchControllerRef.current?.abort()
    const controller = new AbortController()
    searchControllerRef.current = controller
    setSearchState('loading')
    setSearchFeedback(null)
    setSearchRequestId(null)

    try {
      const response = await searchExternalMembers(
        { search: values.search.trim() },
        controller.signal,
      )
      if (!mountedRef.current || searchControllerRef.current !== controller) {
        return
      }
      setMembers(response.data)
      setSearchRequestId(response.meta.requestId || null)
      setSearchState('ready')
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
      setMembers([])
      setSearchState('error')
      if (error instanceof ApiClientError) {
        if (error.status === 401) {
          onUnauthenticated()
          return
        }
        const message =
          error.status === 503
            ? 'Layanan identitas anggota eksternal belum dikonfigurasi atau sedang tidak tersedia. Anda tetap dapat melihat dan mengelola data santri hasil migrasi yang sudah ada.'
            : error.status === 403
              ? 'Anda tidak memiliki izin student:add untuk mencari identitas anggota.'
              : error.message
        setSearchFeedback({
          kind: error.status === 503 ? 'warning' : 'error',
          title:
            error.status === 503
              ? 'Layanan Identitas Anggota Belum Tersedia'
              : 'Gagal Mencari Identitas Anggota',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setSearchFeedback({
          kind: 'error',
          title: 'Gagal Mencari Identitas Anggota',
          message: 'Terjadi gangguan saat menghubungi layanan pencarian anggota.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (searchControllerRef.current === controller) {
        searchControllerRef.current = null
      }
    }
  }

  const onCreateSubmit = async (values: CreateStudentFormValues) => {
    if (isCreating) {
      return
    }
    createControllerRef.current?.abort()
    const controller = new AbortController()
    createControllerRef.current = controller
    setIsCreating(true)
    setCreateFeedback(null)

    try {
      const response = await createStudent(
        {
          memberId: values.memberId.trim(),
          dormitoryId: values.dormitoryId,
        },
        controller.signal,
      )
      if (!mountedRef.current || createControllerRef.current !== controller) {
        return
      }
      setSelectedMember(null)
      createForm.reset({ memberId: '', dormitoryId: '' })
      onCreated(response.data.id, response.meta.requestId || null)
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
          onUnauthenticated()
          return
        }
        const message =
          error.status === 409
            ? 'Santri sudah terdaftar (NIS/ID anggota duplikat) atau data anggota di sumber eksternal memerlukan rekonsiliasi.'
            : error.status === 503
              ? 'Layanan identitas anggota eksternal belum dikonfigurasi atau sedang tidak tersedia sehingga verifikasi anggota tidak dapat diselesaikan.'
              : error.status === 404
                ? 'Anggota atau asrama yang dipilih tidak ditemukan atau berada di luar cakupan kelompok/asrama Anda.'
                : error.message
        setCreateFeedback({
          kind: error.status === 409 ? 'warning' : 'error',
          title:
            error.status === 409
              ? 'Data Memerlukan Rekonsiliasi / Duplikat'
              : 'Gagal Menambahkan Santri',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setCreateFeedback({
          kind: 'error',
          title: 'Gagal Menambahkan Santri',
          message: 'Terjadi gangguan saat menyimpan santri baru.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (createControllerRef.current === controller) {
        createControllerRef.current = null
      }
      if (mountedRef.current) {
        setIsCreating(false)
      }
    }
  }

  return (
    <section aria-label="Tambah santri baru" className="space-y-6">
      <div>
        <Link
          to={canViewStudents ? '/students' : '/'}
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          <ArrowLeft aria-hidden="true" size={14} />
          {canViewStudents
            ? 'Kembali ke Daftar Santri'
            : 'Kembali ke Ringkasan'}
        </Link>
      </div>

      <StudentFeedbackAlert feedback={createFeedback} />

      <Alert className="bg-muted/35">
        <Info aria-hidden="true" />
        <AlertTitle>Sumber Identitas Santri Baru</AlertTitle>
        <AlertDescription>
          Nama, NIS, dan kelompok (Putra/Putri) santri baru diambil langsung
          dari sumber identitas anggota eksternal dan diverifikasi ulang oleh
          server saat penyimpanan. Data kependudukan dan kamar tidak dicatat di
          aplikasi akademik.
        </AlertDescription>
      </Alert>

      {/* Step 1: Search External Member */}
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Search aria-hidden="true" size={19} />
            </div>
            <div>
              <CardTitle>Langkah 1 — Cari Identitas Anggota</CardTitle>
              <CardDescription>
                Masukkan nama, NIS, atau ID anggota (minimal 2 karakter). Hasil
                dibatasi pada kelompok Putra/Putri dalam cakupan Anda.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          <form
            onSubmit={(e) => void searchForm.handleSubmit(onSearchSubmit)(e)}
            noValidate
            className="flex flex-col gap-3 sm:flex-row sm:items-end"
          >
            <div className="flex-1 space-y-1.5">
              <Label htmlFor="external-member-search">
                Kata Kunci Pencarian Anggota
              </Label>
              <Input
                id="external-member-search"
                type="search"
                placeholder="Contoh: Ahmad, 20260001, atau ANG-001…"
                aria-invalid={Boolean(searchForm.formState.errors.search)}
                aria-describedby={
                  searchForm.formState.errors.search
                    ? 'external-member-search-error'
                    : undefined
                }
                disabled={searchState === 'loading' || isCreating}
                {...searchForm.register('search')}
              />
              {searchForm.formState.errors.search?.message && (
                <p
                  id="external-member-search-error"
                  className="text-xs font-medium text-destructive"
                >
                  {searchForm.formState.errors.search.message}
                </p>
              )}
            </div>
            <Button
              type="submit"
              disabled={searchState === 'loading' || isCreating}
            >
              {searchState === 'loading' ? (
                <>
                  <Loader2 aria-hidden="true" size={15} className="animate-spin" />
                  Mencari…
                </>
              ) : (
                <>
                  <Search aria-hidden="true" size={15} />
                  Cari Anggota
                </>
              )}
            </Button>
          </form>

          <StudentFeedbackAlert feedback={searchFeedback} />

          {searchState === 'ready' && members.length === 0 && (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center">
              <p className="text-sm font-medium text-foreground">
                Tidak ada anggota yang cocok dalam cakupan Anda
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Periksa kata kunci pencarian atau pastikan anggota termasuk
                dalam kelompok Putra/Putri yang dapat Anda akses.
              </p>
            </div>
          )}

          {searchState === 'ready' && members.length > 0 && (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
                <span>Ditemukan {members.length} kandidat anggota</span>
                {searchRequestId && (
                  <span className="font-mono">
                    ID permintaan: {searchRequestId}
                  </span>
                )}
              </div>
              <ul className="grid gap-2.5 sm:grid-cols-2">
                {members.map((member) => {
                  const isPicked = selectedMember?.memberId === member.memberId
                  return (
                    <li
                      key={member.memberId}
                      className={`flex items-center justify-between gap-3 rounded-xl border p-3.5 transition-colors ${
                        isPicked
                          ? 'border-primary bg-primary/5'
                          : 'border-border/80 bg-card'
                      }`}
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate text-sm font-semibold text-foreground">
                            {member.name}
                          </span>
                          <StudentGroupBadge group={member.groupScope} />
                        </div>
                        <p className="font-mono text-xs text-muted-foreground">
                          ID Anggota: {member.memberId}
                        </p>
                        <p className="font-mono text-xs text-muted-foreground">
                          NIS: {member.nis ?? 'Mengikuti ID Anggota'}
                        </p>
                      </div>
                      <Button
                        type="button"
                        size="sm"
                        variant={isPicked ? 'secondary' : 'outline'}
                        disabled={isCreating}
                        onClick={() => handleSelectMember(member)}
                      >
                        {isPicked ? (
                          <>
                            <Check aria-hidden="true" size={14} />
                            Dipilih
                          </>
                        ) : (
                          'Pilih'
                        )}
                      </Button>
                    </li>
                  )
                })}
              </ul>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Step 2: Assign Dormitory & Save Student */}
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <UserPlus aria-hidden="true" size={19} />
            </div>
            <div>
              <CardTitle>Langkah 2 — Penempatan Asrama Awal</CardTitle>
              <CardDescription>
                Asrama awal wajib dipilih sesuai kelompok anggota. Penempatan
                kelas dapat dilakukan setelah santri tersimpan.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <form
          onSubmit={(e) => void createForm.handleSubmit(onCreateSubmit)(e)}
          noValidate
        >
          <CardContent className="space-y-4 pt-4">
            {!selectedMember ? (
              <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-6 text-center text-xs text-muted-foreground">
                Pilih salah satu anggota dari hasil pencarian di Langkah 1 untuk
                melanjutkan pemilihan asrama.
              </div>
            ) : (
              <>
                <div className="rounded-xl border border-primary/30 bg-primary/5 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-medium text-muted-foreground">
                        Anggota Terpilih
                      </p>
                      <p className="mt-0.5 text-base font-semibold text-foreground">
                        {selectedMember.name}
                      </p>
                    </div>
                    <StudentGroupBadge group={selectedMember.groupScope} />
                  </div>
                  <div className="mt-2 flex flex-wrap gap-3 font-mono text-xs text-muted-foreground">
                    <span>ID Anggota: {selectedMember.memberId}</span>
                    <span>
                      NIS: {selectedMember.nis ?? 'Mengikuti ID Anggota'}
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5 sm:max-w-md">
                  <Label htmlFor="create-student-dormitory">
                    <Building2 aria-hidden="true" size={14} className="inline" />{' '}
                    Asrama Penempatan ({STUDENT_GROUP_LABELS[selectedMember.groupScope]})
                  </Label>
                  <Select
                    value={selectedDormitoryId || '__none__'}
                    onValueChange={(value) => {
                      if (value === null) {
                        return
                      }
                      createForm.setValue(
                        'dormitoryId',
                        value === '__none__' ? '' : value,
                        { shouldValidate: true },
                      )
                    }}
                    disabled={isCreating || matchingDormitories.length === 0}
                  >
                    <SelectTrigger
                      id="create-student-dormitory"
                      className="w-full bg-background"
                      aria-invalid={Boolean(
                        createForm.formState.errors.dormitoryId,
                      )}
                      aria-describedby={
                        createForm.formState.errors.dormitoryId
                          ? 'create-student-dormitory-error'
                          : undefined
                      }
                    >
                      <SelectValue>
                        {selectedDormitoryName ?? 'Pilih asrama…'}
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="__none__">Pilih asrama…</SelectItem>
                      {matchingDormitories.map((dorm) => (
                        <SelectItem key={dorm.id} value={dorm.id}>
                          {dorm.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {createForm.formState.errors.dormitoryId?.message && (
                    <p
                      id="create-student-dormitory-error"
                      className="text-xs font-medium text-destructive"
                    >
                      {createForm.formState.errors.dormitoryId.message}
                    </p>
                  )}
                  {matchingDormitories.length === 0 && (
                    <p className="text-xs text-amber-700 dark:text-amber-300">
                      Tidak ada asrama kelompok{' '}
                      {STUDENT_GROUP_LABELS[selectedMember.groupScope]} dalam
                      cakupan akun Anda.
                    </p>
                  )}
                </div>
              </>
            )}
          </CardContent>

          <CardFooter className="flex flex-wrap items-center justify-between gap-2 border-t border-border/70 pt-4">
            <Badge variant="outline" className="text-[11px]">
              Status awal: Aktif (tanpa kelas)
            </Badge>
            <Button
              type="submit"
              disabled={
                !selectedMember ||
                matchingDormitories.length === 0 ||
                isCreating
              }
            >
              {isCreating ? (
                <>
                  <Loader2 aria-hidden="true" size={15} className="animate-spin" />
                  Menyimpan Santri…
                </>
              ) : (
                <>
                  <UserPlus aria-hidden="true" size={15} />
                  Simpan Santri
                </>
              )}
            </Button>
          </CardFooter>
        </form>
      </Card>
    </section>
  )
}
