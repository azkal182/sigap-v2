import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Eye,
  GraduationCap,
  Info,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  Search,
  ShieldAlert,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import {
  Card,
  CardAction,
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
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  fetchUsersList,
  type AccessDormitory,
  type AdminUserSummary,
} from '@/features/access'
import { ApiClientError, type ApiPaginationMeta } from '@/lib/api-client'
import { createTeacher, type TeacherItem } from '../api/teaching'
import type {
  TeacherActiveFilter,
  TeachersListStatus,
} from '../hooks/use-teachers-list'
import {
  createTeacherFormSchema,
  isUncertainMutationError,
  teachingSearchFormSchema,
  type CreateTeacherFormValues,
  type SearchOnlyFormValues,
} from '../schemas/teaching-schemas'
import {
  TeachingFeedbackAlert,
  type TeachingMutationFeedback,
} from './TeachingFeedbackAlert'

export interface TeacherListPanelProps {
  status: TeachersListStatus
  teachers: TeacherItem[]
  pagination: ApiPaginationMeta
  requestId: string | null
  errorCode: string | null
  errorMessage: string | null
  page: number
  search: string
  dormitoryId: string
  activeFilter: TeacherActiveFilter
  manageableDormitories: AccessDormitory[]
  canCreateTeacher: boolean
  canViewAdminUsers: boolean
  onPageChange: (page: number) => void
  onApplyFilters: (filters: {
    search: string
    dormitoryId: string
    active: TeacherActiveFilter
  }) => void
  onResetFilters: () => void
  onRetry: () => Promise<void>
  onCreated: () => Promise<void>
  onUnauthenticated: () => void
}

const STATUS_FILTER_LABELS: Record<TeacherActiveFilter, string> = {
  '': 'Semua Status',
  true: 'Aktif',
  false: 'Nonaktif',
}

export function TeacherListPanel({
  status,
  teachers,
  pagination,
  requestId,
  errorCode,
  errorMessage,
  page,
  search,
  dormitoryId,
  activeFilter,
  manageableDormitories,
  canCreateTeacher,
  canViewAdminUsers,
  onPageChange,
  onApplyFilters,
  onResetFilters,
  onRetry,
  onCreated,
  onUnauthenticated,
}: TeacherListPanelProps) {
  const [filterDormId, setFilterDormId] = useState(dormitoryId)
  const [filterActive, setFilterActive] =
    useState<TeacherActiveFilter>(activeFilter)
  const [showCreateForm, setShowCreateForm] = useState(false)
  const [isCreating, setIsCreating] = useState(false)
  const [feedback, setFeedback] = useState<TeachingMutationFeedback | null>(
    null,
  )

  const [accountOptions, setAccountOptions] = useState<AdminUserSummary[]>([])
  const [accountSearch, setAccountSearch] = useState('')
  const [accountsLoading, setAccountsLoading] = useState(false)
  const [accountsError, setAccountsError] = useState<string | null>(null)

  const controllerRef = useRef<AbortController | null>(null)
  const accountsControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
      accountsControllerRef.current?.abort()
    }
  }, [])

  const loadAccountOptions = async (searchQuery: string) => {
    if (!canViewAdminUsers) return
    accountsControllerRef.current?.abort()
    const controller = new AbortController()
    accountsControllerRef.current = controller
    setAccountsLoading(true)
    setAccountsError(null)
    try {
      const result = await fetchUsersList(
        {
          page: 1,
          limit: 50,
          ...(searchQuery.trim() ? { search: searchQuery.trim() } : {}),
        },
        controller.signal,
      )
      if (!mountedRef.current || accountsControllerRef.current !== controller) {
        return
      }
      setAccountOptions(result.items)
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (!mountedRef.current) return
      if (error instanceof ApiClientError && error.status === 401) {
        onUnauthenticated()
        return
      }
      setAccountsError(
        error instanceof ApiClientError
          ? error.message
          : 'Gagal memuat daftar akun pengguna.',
      )
    } finally {
      if (accountsControllerRef.current === controller) {
        accountsControllerRef.current = null
      }
      if (mountedRef.current) {
        setAccountsLoading(false)
      }
    }
  }

  const searchForm = useForm<SearchOnlyFormValues>({
    resolver: zodResolver(teachingSearchFormSchema),
    defaultValues: { search },
  })

  const createForm = useForm<CreateTeacherFormValues>({
    resolver: zodResolver(createTeacherFormSchema),
    defaultValues: {
      userId: '',
      name: '',
      dormitoryIds: [],
    },
  })

  const watchedUserId =
    useWatch({ control: createForm.control, name: 'userId' }) ?? ''
  const watchedDormIds = useWatch({
    control: createForm.control,
    name: 'dormitoryIds',
  })
  const selectedCreateDormIds = useMemo(
    () => watchedDormIds ?? [],
    [watchedDormIds],
  )

  const selectedAccount = useMemo(
    () => accountOptions.find((u) => u.id === watchedUserId) ?? null,
    [accountOptions, watchedUserId],
  )

  const filterDormName = useMemo(
    () => manageableDormitories.find((d) => d.id === filterDormId)?.name ?? null,
    [manageableDormitories, filterDormId],
  )

  const handleFilterSubmit = (values: SearchOnlyFormValues) => {
    onApplyFilters({
      search: values.search,
      dormitoryId: filterDormId,
      active: filterActive,
    })
  }

  const handleReset = () => {
    searchForm.reset({ search: '' })
    setFilterDormId('')
    setFilterActive('')
    onResetFilters()
  }

  const toggleCreateDorm = (id: string) => {
    const next = selectedCreateDormIds.includes(id)
      ? selectedCreateDormIds.filter((item) => item !== id)
      : [...selectedCreateDormIds, id]
    createForm.setValue('dormitoryIds', next, { shouldValidate: true })
  }

  const handleCreateSubmit = async (values: CreateTeacherFormValues) => {
    if (isCreating) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsCreating(true)
    setFeedback(null)

    try {
      const response = await createTeacher(
        {
          userId: values.userId.trim(),
          name: values.name.trim(),
          dormitoryIds: values.dormitoryIds,
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) return
      createForm.reset({ userId: '', name: '', dormitoryIds: [] })
      setShowCreateForm(false)
      setFeedback({
        kind: 'success',
        title: 'Pengajar Baru Berhasil Ditambahkan',
        message: `Pengajar "${values.name.trim()}" tersimpan dengan ${values.dormitoryIds.length} penugasan asrama mengajar (tidak mengubah cakupan akses akun).`,
        requestId: response.meta.requestId || null,
      })
      await onCreated()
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
        if (isUncertainMutationError(error.status, error.code)) {
          setFeedback({
            kind: 'warning',
            title: 'Status Pembuatan Pengajar Belum Dapat Dipastikan',
            message:
              'Koneksi terputus atau melewati batas waktu. Periksa daftar pengajar terlebih dahulu sebelum mencoba mengirim ulang.',
            code: error.code,
            requestId: error.requestId,
          })
          return
        }
        const message =
          error.status === 409
            ? 'Akun pengguna tersebut sudah terdaftar sebagai pengajar.'
            : error.status === 404
              ? 'Akun pengguna atau asrama yang dipilih tidak ditemukan atau berada di luar kewenangan Anda.'
              : error.message
        setFeedback({
          kind: error.status === 409 ? 'warning' : 'error',
          title: 'Gagal Menambahkan Pengajar',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'warning',
          title: 'Status Pembuatan Pengajar Belum Dapat Dipastikan',
          message:
            'Terjadi gangguan komunikasi saat menyimpan pengajar. Periksa daftar pengajar sebelum mencoba lagi.',
          code: 'NETWORK_ERROR',
        })
      }
    } finally {
      if (controllerRef.current === controller) controllerRef.current = null
      if (mountedRef.current) setIsCreating(false)
    }
  }

  const hasActiveFilters =
    search.length > 0 || dormitoryId.length > 0 || activeFilter.length > 0
  const canGoPrev = status === 'ready' && page > 1
  const canGoNext =
    status === 'ready' &&
    pagination.totalPages > 0 &&
    page < pagination.totalPages

  if (status === 'forbidden') {
    return (
      <section aria-label="Daftar pengajar">
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <ShieldAlert aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Akses Daftar Pengajar Ditolak</CardTitle>
                  <Badge variant="destructive">
                    {errorCode ?? 'FORBIDDEN'}
                  </Badge>
                </div>
                <CardDescription>
                  Daftar pengajar memerlukan izin{' '}
                  <code className="font-mono">teacher:view</code> atau{' '}
                  <code className="font-mono">dormitory.teacher:view</code>.
                </CardDescription>
              </div>
            </div>
          </CardHeader>
          <CardContent>
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>Otorisasi Server Menolak Permintaan</AlertTitle>
              <AlertDescription>
                <p>{errorMessage ?? 'Akses ditolak.'}</p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      </section>
    )
  }

  return (
    <section aria-label="Daftar pengajar" className="space-y-5">
      <TeachingFeedbackAlert feedback={feedback} />

      {showCreateForm && canCreateTeacher && (
        <Card className="border-primary/30 shadow-sm">
          <CardHeader className="border-b border-border/70 pb-4">
            <div className="flex items-center justify-between gap-2">
              <div>
                <CardTitle>Tambah Pengajar dari Akun yang Ada</CardTitle>
                <CardDescription>
                  Pembuatan pengajar menautkan akun pengguna yang sudah ada.
                  Tidak membuat password atau mengubah cakupan akses akun; atur
                  hak login di{' '}
                  <Link
                    to="/admin/users"
                    className="font-medium text-primary underline underline-offset-4"
                  >
                    Manajemen Akun
                  </Link>
                  .
                </CardDescription>
              </div>
              <Button
                type="button"
                size="icon-sm"
                variant="ghost"
                aria-label="Tutup form tambah pengajar"
                onClick={() => setShowCreateForm(false)}
                disabled={isCreating}
              >
                <X aria-hidden="true" size={15} />
              </Button>
            </div>
          </CardHeader>
          <form
            onSubmit={(e) =>
              void createForm.handleSubmit(handleCreateSubmit)(e)
            }
            noValidate
          >
            <CardContent className="space-y-4 pt-4">
              {canViewAdminUsers ? (
                <div className="space-y-2 rounded-xl border border-border/80 bg-muted/20 p-3.5">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <div className="flex-1 space-y-1.5">
                      <Label htmlFor="teacher-account-search">
                        Cari Akun Pengguna
                      </Label>
                      <Input
                        id="teacher-account-search"
                        type="search"
                        value={accountSearch}
                        onChange={(e) => setAccountSearch(e.target.value)}
                        placeholder="Cari nama atau username akun…"
                        className="bg-background"
                        disabled={isCreating || accountsLoading}
                      />
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={isCreating || accountsLoading}
                      onClick={() => void loadAccountOptions(accountSearch)}
                    >
                      {accountsLoading ? (
                        <Loader2
                          aria-hidden="true"
                          size={14}
                          className="animate-spin"
                        />
                      ) : (
                        <Search aria-hidden="true" size={14} />
                      )}
                      Muat Akun
                    </Button>
                  </div>

                  {accountsError && (
                    <p className="text-xs font-medium text-destructive">
                      {accountsError}
                    </p>
                  )}

                  <div className="space-y-1.5">
                    <Label htmlFor="create-teacher-account">
                      Pilih Akun Pengguna
                    </Label>
                    <Select
                      value={watchedUserId || '__none__'}
                      onValueChange={(value) => {
                        if (value === null) return
                        const nextId = value === '__none__' ? '' : value
                        createForm.setValue('userId', nextId, {
                          shouldValidate: true,
                        })
                        const found = accountOptions.find(
                          (u) => u.id === nextId,
                        )
                        if (found && !createForm.getValues('name').trim()) {
                          createForm.setValue('name', found.name, {
                            shouldValidate: true,
                          })
                        }
                      }}
                      disabled={isCreating || accountsLoading}
                    >
                      <SelectTrigger
                        id="create-teacher-account"
                        className="w-full bg-background"
                      >
                        <SelectValue>
                          {selectedAccount
                            ? `${selectedAccount.name} (@${selectedAccount.username})`
                            : accountOptions.length > 0
                              ? 'Pilih akun pengguna…'
                              : 'Klik Muat Akun atau isi UUID akun di bawah'}
                        </SelectValue>
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="__none__">
                          Pilih akun pengguna…
                        </SelectItem>
                        {accountOptions.map((u) => (
                          <SelectItem key={u.id} value={u.id}>
                            {u.name} (@{u.username})
                            {u.enabled ? '' : ' · Nonaktif'}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                </div>
              ) : (
                <Alert className="bg-muted/35">
                  <Info aria-hidden="true" />
                  <AlertTitle>Pemilihan Akun Manual</AlertTitle>
                  <AlertDescription>
                    Akun Anda tidak memiliki izin{' '}
                    <code className="font-mono">user:view</code> untuk memuat
                    daftar akun. Masukkan UUID akun pengguna yang sudah ada
                    secara langsung.
                  </AlertDescription>
                </Alert>
              )}

              <div className="grid gap-4 sm:grid-cols-2">
                <div className="space-y-1.5">
                  <Label htmlFor="create-teacher-user-id">
                    UUID Akun Pengguna
                  </Label>
                  <Input
                    id="create-teacher-user-id"
                    type="text"
                    placeholder="00000000-0000-4000-8000-000000000000"
                    className="font-mono text-xs"
                    disabled={isCreating}
                    {...createForm.register('userId')}
                  />
                  {createForm.formState.errors.userId?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {createForm.formState.errors.userId.message}
                    </p>
                  )}
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="create-teacher-name">Nama Pengajar</Label>
                  <Input
                    id="create-teacher-name"
                    type="text"
                    placeholder="Contoh: Ustadz Abdullah"
                    disabled={isCreating}
                    {...createForm.register('name')}
                  />
                  {createForm.formState.errors.name?.message && (
                    <p className="text-xs font-medium text-destructive">
                      {createForm.formState.errors.name.message}
                    </p>
                  )}
                </div>
              </div>

              <fieldset className="space-y-2">
                <legend className="text-sm font-medium text-foreground">
                  Asrama Tempat Mengajar ({selectedCreateDormIds.length} dipilih)
                </legend>
                {manageableDormitories.length === 0 ? (
                  <p className="text-xs text-muted-foreground">
                    Tidak ada asrama dalam cakupan Anda yang dapat ditugaskan.
                  </p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                    {manageableDormitories.map((dorm) => (
                      <div
                        key={dorm.id}
                        className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-xs hover:bg-muted/40"
                      >
                        <Checkbox
                          id={`teacher-create-dorm-${dorm.id}`}
                          checked={selectedCreateDormIds.includes(dorm.id)}
                          disabled={isCreating}
                          onCheckedChange={() => toggleCreateDorm(dorm.id)}
                        />
                        <label
                          htmlFor={`teacher-create-dorm-${dorm.id}`}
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
                )}
                {createForm.formState.errors.dormitoryIds?.message && (
                  <p className="text-xs font-medium text-destructive">
                    {createForm.formState.errors.dormitoryIds.message}
                  </p>
                )}
              </fieldset>
            </CardContent>
            <CardFooter className="flex justify-end gap-2 border-t border-border/70 pt-4">
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={isCreating}
                onClick={() => setShowCreateForm(false)}
              >
                Batal
              </Button>
              <Button type="submit" size="sm" disabled={isCreating}>
                {isCreating ? (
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
                    <Plus aria-hidden="true" size={14} />
                    Simpan Pengajar
                  </>
                )}
              </Button>
            </CardFooter>
          </form>
        </Card>
      )}

      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <GraduationCap aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-lg font-semibold">
                    Direktori Pengajar
                  </CardTitle>
                  {status === 'ready' && (
                    <Badge variant="secondary">
                      {pagination.total} Pengajar
                    </Badge>
                  )}
                </div>
                <CardDescription>
                  Menampilkan pengajar dalam cakupan asrama Anda. Pengajar tanpa
                  penugasan asrama hanya terlihat oleh akun bermode semua asrama
                  dengan kedua kelompok.
                </CardDescription>
              </div>
            </div>

            <CardAction className="flex flex-wrap items-center gap-2">
              {canCreateTeacher && !showCreateForm && (
                <Button
                  type="button"
                  size="sm"
                  onClick={() => {
                    setFeedback(null)
                    setShowCreateForm(true)
                    if (canViewAdminUsers && accountOptions.length === 0) {
                      void loadAccountOptions('')
                    }
                  }}
                >
                  <Plus aria-hidden="true" size={14} />
                  Tambah Pengajar
                </Button>
              )}
              {status === 'error' && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => void onRetry()}
                >
                  <RefreshCw aria-hidden="true" size={14} />
                  Muat ulang
                </Button>
              )}
            </CardAction>
          </div>
        </CardHeader>

        <CardContent className="space-y-4 pt-4">
          <form
            className="grid gap-3 rounded-xl border border-border/80 bg-muted/30 p-3.5 sm:grid-cols-12 sm:items-end"
            onSubmit={(e) =>
              void searchForm.handleSubmit(handleFilterSubmit)(e)
            }
            noValidate
          >
            <div className="space-y-1.5 sm:col-span-4">
              <Label htmlFor="teacher-search">Cari Nama Pengajar</Label>
              <Input
                id="teacher-search"
                type="search"
                placeholder="Ketik nama pengajar…"
                className="h-9 bg-background"
                disabled={status === 'loading'}
                {...searchForm.register('search')}
              />
              {searchForm.formState.errors.search?.message && (
                <p className="text-xs font-medium text-destructive">
                  {searchForm.formState.errors.search.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5 sm:col-span-3">
              <Label htmlFor="teacher-dorm-filter">Filter Asrama</Label>
              <Select
                value={filterDormId || '__all__'}
                onValueChange={(value) => {
                  if (value === null) return
                  setFilterDormId(value === '__all__' ? '' : value)
                }}
                disabled={status === 'loading'}
              >
                <SelectTrigger
                  id="teacher-dorm-filter"
                  className="w-full bg-background data-[size=default]:h-9"
                >
                  <SelectValue>
                    {filterDormName ?? 'Semua Asrama'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">Semua Asrama</SelectItem>
                  {manageableDormitories.map((dorm) => (
                    <SelectItem key={dorm.id} value={dorm.id}>
                      {dorm.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="teacher-status-filter">Status</Label>
              <Select
                value={filterActive || '__all__'}
                onValueChange={(value) => {
                  if (value === null) return
                  setFilterActive(
                    value === '__all__' ? '' : (value as TeacherActiveFilter),
                  )
                }}
                disabled={status === 'loading'}
              >
                <SelectTrigger
                  id="teacher-status-filter"
                  className="w-full bg-background data-[size=default]:h-9"
                >
                  <SelectValue>
                    {STATUS_FILTER_LABELS[filterActive]}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__all__">Semua Status</SelectItem>
                  <SelectItem value="true">Aktif</SelectItem>
                  <SelectItem value="false">Nonaktif</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex items-center gap-2 sm:col-span-3">
              <Button
                type="submit"
                className="flex-1"
                disabled={status === 'loading'}
              >
                <Search aria-hidden="true" size={14} />
                Terapkan
              </Button>
              {hasActiveFilters && (
                <Button
                  type="button"
                  variant="outline"
                  size="icon-sm"
                  aria-label="Reset filter pengajar"
                  disabled={status === 'loading'}
                  onClick={handleReset}
                >
                  <RotateCcw aria-hidden="true" size={14} />
                </Button>
              )}
            </div>
          </form>

          {status === 'error' && (
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>{errorCode ?? 'SERVICE_UNAVAILABLE'}</AlertTitle>
              <AlertDescription>
                <p>{errorMessage ?? 'Gagal memuat daftar pengajar.'}</p>
                {requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          )}

          {status === 'loading' ? (
            <div className="flex flex-col items-center justify-center gap-2.5 py-14 text-center">
              <Loader2
                aria-hidden="true"
                className="animate-spin text-primary"
                size={24}
              />
              <p
                role="status"
                aria-live="polite"
                className="text-sm font-medium"
              >
                Memuat daftar pengajar…
              </p>
              <p className="text-xs text-muted-foreground">
                Memuat halaman {page}…
              </p>
            </div>
          ) : status === 'ready' && teachers.length === 0 ? (
            <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-12 text-center">
              <p className="text-sm font-medium text-foreground">
                Tidak ada pengajar yang ditemukan
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {hasActiveFilters
                  ? 'Ubah kata kunci atau saringan untuk melihat pengajar lain dalam cakupan Anda.'
                  : 'Belum ada data pengajar dalam cakupan asrama Anda.'}
              </p>
              {hasActiveFilters && (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-3"
                  onClick={handleReset}
                >
                  Reset Filter
                </Button>
              )}
            </div>
          ) : status === 'ready' ? (
            <div className="overflow-x-auto rounded-xl border border-border/80">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nama Pengajar</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Asrama Tempat Mengajar</TableHead>
                    <TableHead className="text-right">Aksi</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {teachers.map((teacher) => (
                    <TableRow key={teacher.id}>
                      <TableCell className="font-medium text-foreground">
                        {teacher.name}
                      </TableCell>
                      <TableCell>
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
                      </TableCell>
                      <TableCell>
                        {teacher.dormitories.length === 0 ? (
                          <Badge
                            variant="outline"
                            className="border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-200"
                          >
                            Belum ditugaskan ke asrama
                          </Badge>
                        ) : (
                          <div className="flex flex-wrap gap-1.5">
                            {teacher.dormitories.map((dorm) => (
                              <Badge
                                key={dorm.id}
                                variant="outline"
                                className="text-[11px]"
                              >
                                {dorm.name}
                              </Badge>
                            ))}
                          </div>
                        )}
                      </TableCell>
                      <TableCell className="text-right">
                        <Link
                          to={`/teaching/teachers/${encodeURIComponent(teacher.id)}`}
                          className={buttonVariants({
                            size: 'xs',
                            variant: 'outline',
                          })}
                        >
                          <Eye aria-hidden="true" size={13} />
                          Detail
                        </Link>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          ) : null}
        </CardContent>

        <CardFooter className="flex flex-col justify-between gap-3 border-t border-border/70 pt-4 sm:flex-row sm:items-center">
          <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
            {status === 'ready' ? (
              <span>
                Halaman {pagination.page} dari{' '}
                {Math.max(1, pagination.totalPages)} ({pagination.total}{' '}
                pengajar)
              </span>
            ) : (
              <span>Memuat halaman {page}…</span>
            )}
            {requestId && (
              <span className="font-mono">ID permintaan: {requestId}</span>
            )}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canGoPrev}
              onClick={() => onPageChange(page - 1)}
            >
              <ChevronLeft aria-hidden="true" size={14} />
              Sebelumnya
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={!canGoNext}
              onClick={() => onPageChange(page + 1)}
            >
              Berikutnya
              <ChevronRight aria-hidden="true" size={14} />
            </Button>
          </div>
        </CardFooter>
      </Card>
    </section>
  )
}
