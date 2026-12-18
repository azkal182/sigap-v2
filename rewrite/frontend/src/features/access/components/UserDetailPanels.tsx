import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertTriangle,
  ArrowLeft,
  Building2,
  Eye,
  EyeOff,
  GraduationCap,
  KeyRound,
  Loader2,
  Power,
  Save,
  Shield,
  ShieldAlert,
  UserCheck,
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
import { Checkbox } from '@/components/ui/checkbox'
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
  resetAdminUserPassword,
  setAdminUserAccess,
  updateAdminUser,
  type AccessDormitory,
  type AccessPermission,
  type AdminRoleSummary,
  type AdminUserDetail,
  type GroupScope,
  type PermissionOverride,
  type UpdateUserRequest,
} from '../api/access'
import {
  byteLength,
  formatPermissionKey,
  GROUP_SCOPE_LABELS,
  GROUP_SCOPE_OPTIONS,
  resetUserPasswordFormSchema,
  SCOPE_REVIEW_REASON_LABELS,
  updateUserProfileFormSchema,
  type ResetUserPasswordFormValues,
  type UpdateUserProfileFormValues,
} from '../schemas/access-schemas'
import type { OverrideChoice } from '../schemas/permission-groups'
import {
  AccessFeedbackAlert,
  type MutationFeedback,
} from './AccessFeedbackAlert'
import { GroupedPermissionOverrides } from './GroupedPermissionOverrides'

export interface UserDetailPanelsProps {
  userDetail: AdminUserDetail
  detailRequestId: string | null
  currentUserId: string | null
  roles: AdminRoleSummary[]
  permissions: AccessPermission[]
  dormitories: AccessDormitory[]
  actorGroupScopes: GroupScope[]
  actorAllDormitories: boolean
  canEditUser: boolean
  canDeactivateUser: boolean
  banner: MutationFeedback | null
  onBannerChange: (feedback: MutationFeedback | null) => void
  onReload: () => Promise<void>
  onUnauthenticated: () => void
}

export function UserDetailPanels({
  userDetail,
  detailRequestId,
  currentUserId,
  roles,
  permissions,
  dormitories,
  actorGroupScopes,
  actorAllDormitories,
  canEditUser,
  canDeactivateUser,
  banner,
  onBannerChange,
  onReload,
  onUnauthenticated,
}: UserDetailPanelsProps) {
  const isSelf = currentUserId === userDetail.id
  const setBanner = onBannerChange
  const scopeReview = userDetail.scopeReview ?? []
  const teacherAssignment = userDetail.teacherAssignment ?? null
  const effectiveAllDormitories = userDetail.allDormitories ?? false
  const hasEmptyEffectiveScope =
    !effectiveAllDormitories &&
    (userDetail.groupScopes.length === 0 ||
      userDetail.dormitoryIds.length === 0)

  // Profile state
  const [confirmUsernameRevocation, setConfirmUsernameRevocation] =
    useState(false)
  const [isSavingProfile, setIsSavingProfile] = useState(false)

  // Activation / deactivation state
  const [showDeactivateConfirm, setShowDeactivateConfirm] = useState(false)
  const [isTogglingStatus, setIsTogglingStatus] = useState(false)

  // Password reset state
  const [showResetPassword, setShowResetPassword] = useState(false)
  const [isResettingPassword, setIsResettingPassword] = useState(false)

  // Access assignment state (initialized from direct assignments, NOT effective arrays)
  const [selectedRoleId, setSelectedRoleId] = useState(
    userDetail.role?.id ?? '',
  )
  const [selectedGroups, setSelectedGroups] = useState<GroupScope[]>(
    userDetail.groupScopes,
  )
  const [selectedAllDormitories, setSelectedAllDormitories] = useState(
    effectiveAllDormitories,
  )
  const [selectedDirectDormitories, setSelectedDirectDormitories] = useState<
    string[]
  >(userDetail.directDormitoryIds)
  const [overrideMap, setOverrideMap] = useState<Record<string, OverrideChoice>>(
    () => {
      const next: Record<string, OverrideChoice> = {}
      for (const item of userDetail.permissionOverrides) {
        next[item.permissionId] = item.allow ? 'allow' : 'deny'
      }
      return next
    },
  )
  const [confirmAccessRevocation, setConfirmAccessRevocation] = useState(false)
  const [isSavingAccess, setIsSavingAccess] = useState(false)

  const activeControllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      activeControllerRef.current?.abort()
    }
  }, [])

  const {
    register: registerProfile,
    handleSubmit: handleProfileSubmit,
    control: profileControl,
    formState: { errors: profileErrors },
  } = useForm<UpdateUserProfileFormValues>({
    resolver: zodResolver(updateUserProfileFormSchema),
    defaultValues: {
      name: userDetail.name,
      username: userDetail.username,
    },
  })

  const watchedUsername = useWatch({ control: profileControl, name: 'username' })
  const watchedName = useWatch({ control: profileControl, name: 'name' })
  const usernameChanged = watchedUsername !== userDetail.username
  const nameChanged = watchedName.trim() !== userDetail.name

  const {
    register: registerPassword,
    handleSubmit: handlePasswordSubmit,
    reset: resetPasswordForm,
    setValue: setPasswordValue,
    control: passwordControl,
    formState: { errors: passwordErrors },
  } = useForm<ResetUserPasswordFormValues>({
    resolver: zodResolver(resetUserPasswordFormSchema),
    defaultValues: {
      newPassword: '',
      confirmPassword: '',
      confirmSessionRevocation: false,
    },
  })

  const watchedNewPassword =
    useWatch({ control: passwordControl, name: 'newPassword' }) ?? ''
  const watchedConfirmSessionRevocation = Boolean(
    useWatch({ control: passwordControl, name: 'confirmSessionRevocation' }),
  )

  const permissionLookup = useMemo(() => {
    const map = new Map<string, AccessPermission>()
    for (const perm of permissions) {
      map.set(perm.id, perm)
    }
    return map
  }, [permissions])

  const dormitoryLookup = useMemo(() => {
    const map = new Map<string, AccessDormitory>()
    for (const dorm of dormitories) {
      map.set(dorm.id, dorm)
    }
    return map
  }, [dormitories])

  const availableGroupOptions = useMemo(() => {
    if (actorGroupScopes.length > 0) {
      return GROUP_SCOPE_OPTIONS.filter((g) => actorGroupScopes.includes(g))
    }
    return [...GROUP_SCOPE_OPTIONS]
  }, [actorGroupScopes])

  const roleOptions = useMemo(() => {
    if (
      userDetail.role &&
      !roles.some((role) => role.id === userDetail.role?.id)
    ) {
      return [userDetail.role, ...roles]
    }
    return roles
  }, [roles, userDetail.role])

  const anyMutationRunning =
    isSavingProfile || isTogglingStatus || isResettingPassword || isSavingAccess

  const handleApiError = (title: string, error: unknown) => {
    if (error instanceof ApiClientError) {
      if (error.status === 401) {
        onUnauthenticated()
        return
      }
      const message =
        error.status === 409
          ? 'Username sudah digunakan oleh akun lain.'
          : error.status === 429
            ? 'Terlalu banyak permintaan dalam waktu singkat. Coba lagi nanti.'
            : error.message
      setBanner({
        kind: 'error',
        title,
        message,
        code: error.code,
        requestId: error.requestId,
      })
      return
    }
    setBanner({
      kind: 'error',
      title,
      message: 'Terjadi gangguan saat menghubungi server.',
      code: 'SERVICE_UNAVAILABLE',
    })
  }

  const onSubmitProfile = async (values: UpdateUserProfileFormValues) => {
    if (anyMutationRunning) {
      return
    }
    const payload: UpdateUserRequest = {}
    if (values.name.trim() !== userDetail.name) {
      payload.name = values.name.trim()
    }
    if (values.username !== userDetail.username) {
      if (!confirmUsernameRevocation) {
        setBanner({
          kind: 'error',
          title: 'Konfirmasi Diperlukan',
          message:
            'Centang konfirmasi pencabutan sesi sebelum mengubah username akun.',
          code: 'CONFIRMATION_REQUIRED',
        })
        return
      }
      payload.username = values.username
    }
    if (payload.name === undefined && payload.username === undefined) {
      return
    }

    const controller = new AbortController()
    activeControllerRef.current = controller
    setIsSavingProfile(true)
    setBanner(null)
    try {
      const response = await updateAdminUser(
        userDetail.id,
        payload,
        controller.signal,
      )
      if (!mountedRef.current || activeControllerRef.current !== controller) {
        return
      }
      setConfirmUsernameRevocation(false)
      setBanner({
        kind: 'success',
        title: 'Profil Akun Diperbarui',
        message: payload.username
          ? 'Nama/username diperbarui dan seluruh sesi aktif akun ini telah dicabut.'
          : 'Nama akun berhasil diperbarui.',
        requestId: response.meta.requestId || null,
      })
      await onReload()
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (mountedRef.current) {
        handleApiError('Gagal Memperbarui Profil Akun', error)
      }
    } finally {
      if (activeControllerRef.current === controller) {
        activeControllerRef.current = null
      }
      if (mountedRef.current) {
        setIsSavingProfile(false)
      }
    }
  }

  const handleSetEnabled = async (nextEnabled: boolean) => {
    if (anyMutationRunning) {
      return
    }
    const controller = new AbortController()
    activeControllerRef.current = controller
    setIsTogglingStatus(true)
    setBanner(null)
    try {
      const response = await updateAdminUser(
        userDetail.id,
        { enabled: nextEnabled },
        controller.signal,
      )
      if (!mountedRef.current || activeControllerRef.current !== controller) {
        return
      }
      setShowDeactivateConfirm(false)
      setBanner({
        kind: 'success',
        title: nextEnabled ? 'Akun Diaktifkan' : 'Akun Dinonaktifkan',
        message: nextEnabled
          ? 'Akun sekarang aktif dan dapat digunakan untuk login.'
          : 'Akun telah dinonaktifkan dan seluruh sesi aktifnya dicabut.',
        requestId: response.meta.requestId || null,
      })
      await onReload()
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (mountedRef.current) {
        handleApiError(
          nextEnabled
            ? 'Gagal Mengaktifkan Akun'
            : 'Gagal Menonaktifkan Akun',
          error,
        )
      }
    } finally {
      if (activeControllerRef.current === controller) {
        activeControllerRef.current = null
      }
      if (mountedRef.current) {
        setIsTogglingStatus(false)
      }
    }
  }

  const onSubmitResetPassword = async (values: ResetUserPasswordFormValues) => {
    if (anyMutationRunning) {
      return
    }
    const controller = new AbortController()
    activeControllerRef.current = controller
    setIsResettingPassword(true)
    setBanner(null)
    try {
      const response = await resetAdminUserPassword(
        userDetail.id,
        { newPassword: values.newPassword },
        controller.signal,
      )
      if (!mountedRef.current || activeControllerRef.current !== controller) {
        return
      }
      resetPasswordForm({
        newPassword: '',
        confirmPassword: '',
        confirmSessionRevocation: false,
      })
      setBanner({
        kind: 'success',
        title: 'Password Berhasil Direset',
        message:
          'Password baru telah ditetapkan dan seluruh sesi aktif akun sasaran telah dicabut.',
        requestId: response.meta.requestId || null,
      })
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (mountedRef.current) {
        handleApiError('Gagal Mereset Password', error)
      }
    } finally {
      if (activeControllerRef.current === controller) {
        activeControllerRef.current = null
      }
      if (mountedRef.current) {
        setIsResettingPassword(false)
      }
    }
  }

  const matchingDormitories = useMemo(
    () =>
      dormitories.filter((dorm) => selectedGroups.includes(dorm.groupScope)),
    [dormitories, selectedGroups],
  )

  const toggleGroup = (group: GroupScope) => {
    const nextGroups = selectedGroups.includes(group)
      ? selectedGroups.filter((item) => item !== group)
      : [...selectedGroups, group]
    setSelectedGroups(nextGroups)
    const allowedDormIds = new Set(
      dormitories
        .filter((dorm) => nextGroups.includes(dorm.groupScope))
        .map((dorm) => dorm.id),
    )
    setSelectedDirectDormitories((prev) =>
      prev.filter((id) => allowedDormIds.has(id)),
    )
  }

  const toggleAllDormitories = (checked: boolean) => {
    if (!actorAllDormitories) {
      return
    }
    setSelectedAllDormitories(checked)
    if (checked) {
      setSelectedDirectDormitories([])
    }
  }

  const toggleDirectDormitory = (dormId: string) => {
    setSelectedDirectDormitories((prev) =>
      prev.includes(dormId)
        ? prev.filter((item) => item !== dormId)
        : [...prev, dormId],
    )
  }

  const assignReviewDormitory = (dormId: string) => {
    if (selectedAllDormitories || isSelf || !canEditUser) {
      return
    }
    setSelectedDirectDormitories((prev) =>
      prev.includes(dormId) ? prev : [...prev, dormId],
    )
  }

  const teacherPrefillCandidate = useMemo(() => {
    if (!teacherAssignment) {
      return { groups: [] as GroupScope[], dormitoryIds: [] as string[] }
    }
    const groups = Array.from(
      new Set(
        teacherAssignment.dormitories
          .map((dorm) => dorm.groupScope)
          .filter((scope) => actorGroupScopes.includes(scope)),
      ),
    )
    const dormitoryIds = teacherAssignment.dormitories
      .filter((dorm) => actorGroupScopes.includes(dorm.groupScope))
      .map((dorm) => dorm.id)
    return { groups, dormitoryIds }
  }, [teacherAssignment, actorGroupScopes])

  const isTeacherAssignmentAlreadySelected =
    teacherPrefillCandidate.groups.every((g) => selectedGroups.includes(g)) &&
    teacherPrefillCandidate.dormitoryIds.every((id) =>
      selectedDirectDormitories.includes(id),
    )

  const prefillTeacherAssignmentScope = () => {
    if (
      selectedAllDormitories ||
      isSelf ||
      !canEditUser ||
      teacherPrefillCandidate.dormitoryIds.length === 0
    ) {
      return
    }
    setSelectedGroups((prev) =>
      Array.from(new Set([...prev, ...teacherPrefillCandidate.groups])),
    )
    setSelectedDirectDormitories((prev) =>
      Array.from(
        new Set([...prev, ...teacherPrefillCandidate.dormitoryIds]),
      ),
    )
  }

  const setOverrideChoice = (permissionId: string, choice: OverrideChoice) => {
    setOverrideMap((prev) => {
      if (choice === 'inherit') {
        const rest = { ...prev }
        delete rest[permissionId]
        return rest
      }
      return { ...prev, [permissionId]: choice }
    })
  }

  const resetOverrideGroup = (permissionIds: string[]) => {
    setOverrideMap((prev) => {
      const next = { ...prev }
      for (const id of permissionIds) {
        delete next[id]
      }
      return next
    })
  }

  const handleSaveAccess = async (e: React.FormEvent) => {
    e.preventDefault()
    if (anyMutationRunning || isSelf) {
      return
    }
    if (!selectedRoleId) {
      setBanner({
        kind: 'error',
        title: 'Role Wajib Dipilih',
        message: 'Pilih role sebelum menyimpan perubahan akses akun.',
        code: 'INVALID_REQUEST',
      })
      return
    }
    if (
      selectedAllDormitories &&
      !(selectedGroups.includes('PUTRA') && selectedGroups.includes('PUTRI'))
    ) {
      setBanner({
        kind: 'error',
        title: 'Kedua Kelompok Diperlukan',
        message:
          'Mode semua asrama mewajibkan kedua kelompok (Putra dan Putri) dipilih pada akun.',
        code: 'INVALID_REQUEST',
      })
      return
    }
    if (!confirmAccessRevocation) {
      setBanner({
        kind: 'error',
        title: 'Konfirmasi Diperlukan',
        message:
          'Centang konfirmasi dampak pencabutan sesi sebelum menyimpan perubahan akses.',
        code: 'CONFIRMATION_REQUIRED',
      })
      return
    }

    const permissionOverrides: PermissionOverride[] = Object.entries(
      overrideMap,
    )
      .filter(([, choice]) => choice === 'allow' || choice === 'deny')
      .map(([permissionId, choice]) => ({
        permissionId,
        allow: choice === 'allow',
      }))

    const allowedDormIds = new Set(
      dormitories
        .filter((dorm) => selectedGroups.includes(dorm.groupScope))
        .map((dorm) => dorm.id),
    )
    const effectiveDormitoryIds = selectedAllDormitories
      ? []
      : selectedDirectDormitories.filter((id) => allowedDormIds.has(id))

    const controller = new AbortController()
    activeControllerRef.current = controller
    setIsSavingAccess(true)
    setBanner(null)
    try {
      const response = await setAdminUserAccess(
        userDetail.id,
        {
          roleId: selectedRoleId,
          groups: selectedGroups,
          allDormitories: selectedAllDormitories,
          dormitoryIds: effectiveDormitoryIds,
          permissionOverrides,
        },
        controller.signal,
      )
      if (!mountedRef.current || activeControllerRef.current !== controller) {
        return
      }
      setConfirmAccessRevocation(false)
      setBanner({
        kind: 'success',
        title: 'Hak Akses & Cakupan Diperbarui',
        message: selectedAllDormitories
          ? 'Role, kelompok, mode semua asrama, dan override permission telah diperbarui; seluruh sesi aktif akun sasaran dicabut.'
          : 'Role, kelompok, asrama akun, dan override permission telah diperbarui; seluruh sesi aktif akun sasaran dicabut.',
        requestId: response.meta.requestId || null,
      })
      await onReload()
    } catch (error) {
      if (
        controller.signal.aborted ||
        (error instanceof DOMException && error.name === 'AbortError')
      ) {
        return
      }
      if (mountedRef.current) {
        handleApiError('Gagal Memperbarui Hak Akses Akun', error)
      }
    } finally {
      if (activeControllerRef.current === controller) {
        activeControllerRef.current = null
      }
      if (mountedRef.current) {
        setIsSavingAccess(false)
      }
    }
  }

  return (
    <section aria-label="Detail administrasi akun" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/admin/users"
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          <ArrowLeft aria-hidden="true" size={14} />
          Kembali ke Daftar Akun
        </Link>
        {detailRequestId && (
          <span className="font-mono text-xs text-muted-foreground">
            ID permintaan: {detailRequestId}
          </span>
        )}
      </div>

      <AccessFeedbackAlert feedback={banner} />

      {/* Ringkasan Identitas & Status */}
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3.5">
              <div className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground shadow-xs">
                <UserCheck aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle className="text-xl font-semibold">
                    {userDetail.name}
                  </CardTitle>
                  <Badge variant={userDetail.enabled ? 'default' : 'outline'}>
                    {userDetail.enabled ? 'Aktif' : 'Nonaktif'}
                  </Badge>
                  {userDetail.role && (
                    <Badge variant="secondary">{userDetail.role.name}</Badge>
                  )}
                  {isSelf && <Badge variant="outline">Akun Anda Sendiri</Badge>}
                </div>
                <CardDescription className="mt-0.5 font-mono text-xs">
                  @{userDetail.username} · ID: {userDetail.id}
                </CardDescription>
              </div>
            </div>
          </div>
        </CardHeader>

        <CardContent className="grid gap-6 pt-5 lg:grid-cols-2">
          {/* Edit Profil (user:edit) */}
          <form
            onSubmit={(e) => void handleProfileSubmit(onSubmitProfile)(e)}
            noValidate
            className="space-y-4 rounded-xl border border-border/80 bg-muted/20 p-4"
          >
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Identitas Akun
              </h2>
              <p className="text-xs text-muted-foreground">
                Perubahan nama dan username memerlukan izin{' '}
                <code className="font-mono">user:edit</code>.
              </p>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-user-name">Nama Lengkap</Label>
              <Input
                id="edit-user-name"
                type="text"
                aria-invalid={Boolean(profileErrors.name)}
                disabled={anyMutationRunning || !canEditUser}
                {...registerProfile('name')}
              />
              {profileErrors.name?.message && (
                <p className="text-xs font-medium text-destructive">
                  {profileErrors.name.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="edit-user-username">Username</Label>
              <Input
                id="edit-user-username"
                type="text"
                aria-invalid={Boolean(profileErrors.username)}
                disabled={anyMutationRunning || !canEditUser}
                {...registerProfile('username')}
              />
              {profileErrors.username?.message && (
                <p className="text-xs font-medium text-destructive">
                  {profileErrors.username.message}
                </p>
              )}
            </div>

            {usernameChanged && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                <div className="flex items-start gap-2">
                  <Checkbox
                    id="user-detail-confirm-username-revocation"
                    className="mt-0.5"
                    checked={confirmUsernameRevocation}
                    onCheckedChange={(checked) =>
                      setConfirmUsernameRevocation(Boolean(checked))
                    }
                    disabled={anyMutationRunning}
                  />
                  <label
                    htmlFor="user-detail-confirm-username-revocation"
                    className="cursor-pointer"
                  >
                    Saya memahami perubahan <strong>username</strong> akan
                    segera mencabut seluruh sesi aktif akun ini.
                  </label>
                </div>
              </div>
            )}

            <Button
              type="submit"
              size="sm"
              disabled={
                anyMutationRunning ||
                !canEditUser ||
                (!nameChanged && !usernameChanged)
              }
            >
              {isSavingProfile ? (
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
                  Simpan Identitas
                </>
              )}
            </Button>
          </form>

          {/* Status Aktivasi / Penonaktifan */}
          <div className="space-y-4 rounded-xl border border-border/80 bg-muted/20 p-4">
            <div>
              <h2 className="text-sm font-semibold text-foreground">
                Status Aktivasi Akun
              </h2>
              <p className="text-xs text-muted-foreground">
                Aktivasi memerlukan <code className="font-mono">user:edit</code>
                ; penonaktifan memerlukan{' '}
                <code className="font-mono">user:delete</code> dan mencabut
                seluruh sesi.
              </p>
            </div>

            <div className="rounded-lg border border-border bg-background p-3.5 text-sm">
              <div className="flex items-center justify-between gap-2">
                <span className="text-muted-foreground">Status saat ini:</span>
                <Badge variant={userDetail.enabled ? 'default' : 'outline'}>
                  {userDetail.enabled ? 'Aktif (Dapat Login)' : 'Nonaktif'}
                </Badge>
              </div>
            </div>

            {userDetail.enabled && hasEmptyEffectiveScope && (
              <Alert className="border-amber-500/50 bg-amber-500/10">
                <AlertTriangle aria-hidden="true" />
                <AlertTitle>Cakupan Kelompok &amp; Asrama Masih Kosong</AlertTitle>
                <AlertDescription>
                  Akun ini aktif untuk login, tetapi belum memiliki cakupan
                  kelompok (Putra/Putri) atau asrama sehingga jadwal, santri,
                  dan absensi belum akan muncul. Tetapkan cakupan pada panel{' '}
                  <strong>Role, Cakupan &amp; Hak Akses</strong> di bawah.
                </AlertDescription>
              </Alert>
            )}

            {userDetail.enabled ? (
              showDeactivateConfirm ? (
                <Alert
                  variant="destructive"
                  className="border-destructive/40 bg-destructive/5"
                >
                  <AlertTriangle aria-hidden="true" />
                  <AlertTitle>Konfirmasi Penonaktifan Akun</AlertTitle>
                  <AlertDescription className="space-y-3">
                    <p>
                      Menonaktifkan <strong>@{userDetail.username}</strong> akan
                      segera mencabut seluruh sesi aktif dan mencegah login
                      kembali sampai diaktifkan lagi.
                    </p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant="destructive"
                        disabled={anyMutationRunning}
                        onClick={() => void handleSetEnabled(false)}
                      >
                        {isTogglingStatus ? (
                          <>
                            <Loader2
                              aria-hidden="true"
                              size={14}
                              className="animate-spin"
                            />
                            Menonaktifkan…
                          </>
                        ) : (
                          'Ya, Nonaktifkan & Cabut Sesi'
                        )}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={anyMutationRunning}
                        onClick={() => setShowDeactivateConfirm(false)}
                      >
                        Batal
                      </Button>
                    </div>
                  </AlertDescription>
                </Alert>
              ) : (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={anyMutationRunning || !canDeactivateUser}
                  onClick={() => setShowDeactivateConfirm(true)}
                >
                  <Power aria-hidden="true" size={14} />
                  Nonaktifkan Akun
                </Button>
              )
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={anyMutationRunning || !canEditUser}
                onClick={() => void handleSetEnabled(true)}
              >
                {isTogglingStatus ? (
                  <>
                    <Loader2
                      aria-hidden="true"
                      size={14}
                      className="animate-spin"
                    />
                    Mengaktifkan…
                  </>
                ) : (
                  <>
                    <Power aria-hidden="true" size={14} />
                    Aktifkan Akun
                  </>
                )}
              </Button>
            )}
          </div>
        </CardContent>
      </Card>

      {/* Reset Password Langsung */}
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <KeyRound aria-hidden="true" size={18} />
            </div>
            <div>
              <CardTitle>Reset Password Akun</CardTitle>
              <CardDescription>
                Menetapkan password baru secara langsung (8–72 byte) dan segera
                mencabut seluruh sesi aktif akun sasaran.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <form
          onSubmit={(e) => void handlePasswordSubmit(onSubmitResetPassword)(e)}
          noValidate
        >
          <CardContent className="space-y-4 pt-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="reset-new-password">Password Baru</Label>
                <div className="flex items-center gap-2">
                  <Input
                    id="reset-new-password"
                    type={showResetPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    placeholder="8 sampai 72 byte"
                    aria-invalid={Boolean(passwordErrors.newPassword)}
                    disabled={anyMutationRunning || !canEditUser}
                    {...registerPassword('newPassword')}
                  />
                  <Button
                    type="button"
                    size="icon-sm"
                    variant="outline"
                    aria-label={
                      showResetPassword
                        ? 'Sembunyikan password baru'
                        : 'Tampilkan password baru'
                    }
                    onClick={() => setShowResetPassword((prev) => !prev)}
                    disabled={anyMutationRunning}
                  >
                    {showResetPassword ? (
                      <EyeOff aria-hidden="true" size={15} />
                    ) : (
                      <Eye aria-hidden="true" size={15} />
                    )}
                  </Button>
                </div>
                <p className="text-[11px] text-muted-foreground">
                  Panjang saat ini: {byteLength(watchedNewPassword)} byte.
                </p>
                {passwordErrors.newPassword?.message && (
                  <p className="text-xs font-medium text-destructive">
                    {passwordErrors.newPassword.message}
                  </p>
                )}
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="reset-confirm-password">
                  Konfirmasi Password Baru
                </Label>
                <Input
                  id="reset-confirm-password"
                  type={showResetPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  placeholder="Ketik ulang password baru"
                  aria-invalid={Boolean(passwordErrors.confirmPassword)}
                  disabled={anyMutationRunning || !canEditUser}
                  {...registerPassword('confirmPassword')}
                />
                {passwordErrors.confirmPassword?.message && (
                  <p className="text-xs font-medium text-destructive">
                    {passwordErrors.confirmPassword.message}
                  </p>
                )}
              </div>
            </div>

            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
              <div className="flex items-start gap-2">
                <Checkbox
                  id="user-detail-confirm-password-revocation"
                  className="mt-0.5"
                  checked={watchedConfirmSessionRevocation}
                  onCheckedChange={(checked) =>
                    setPasswordValue(
                      'confirmSessionRevocation',
                      Boolean(checked),
                      { shouldValidate: true },
                    )
                  }
                  disabled={anyMutationRunning || !canEditUser}
                />
                <label
                  htmlFor="user-detail-confirm-password-revocation"
                  className="cursor-pointer"
                >
                  Saya memahami bahwa reset password ini akan segera mencabut
                  seluruh sesi aktif milik <strong>@{userDetail.username}</strong>.
                </label>
              </div>
              {passwordErrors.confirmSessionRevocation?.message && (
                <p className="mt-1.5 font-medium text-destructive">
                  {passwordErrors.confirmSessionRevocation.message}
                </p>
              )}
            </div>
          </CardContent>

          <CardFooter>
            <Button
              type="submit"
              size="sm"
              variant="outline"
              disabled={anyMutationRunning || !canEditUser}
            >
              {isResettingPassword ? (
                <>
                  <Loader2
                    aria-hidden="true"
                    size={14}
                    className="animate-spin"
                  />
                  Mereset Password…
                </>
              ) : (
                <>
                  <KeyRound aria-hidden="true" size={14} />
                  Tetapkan Password Baru
                </>
              )}
            </Button>
          </CardFooter>
        </form>
      </Card>

      {/* Role, Cakupan & Override Permission */}
      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Shield aria-hidden="true" size={18} />
            </div>
            <div>
              <CardTitle>Role, Cakupan &amp; Hak Akses</CardTitle>
              <CardDescription>
                Role mengatur permission, sedangkan cakupan kelompok, mode semua
                asrama, dan asrama ditetapkan langsung pada akun.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-6 pt-4">
          {/* Read-only effective access summary */}
          <div className="space-y-3 rounded-xl border border-border/80 bg-muted/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Hak Efektif Saat Ini (Read-Only)
              </h3>
              <div className="flex flex-wrap items-center gap-1.5">
                <Badge
                  variant={effectiveAllDormitories ? 'default' : 'outline'}
                >
                  {effectiveAllDormitories
                    ? 'Mode Semua Asrama (Otomatis)'
                    : 'Mode Asrama Tertentu'}
                </Badge>
                {scopeReview.length > 0 && (
                  <Badge
                    variant="outline"
                    className="border-amber-500/50 bg-amber-500/10 text-amber-800 dark:text-amber-300"
                  >
                    {scopeReview.length} Catatan Tinjauan
                  </Badge>
                )}
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-3">
              <div>
                <p className="text-xs font-medium text-muted-foreground">
                  Kelompok Efektif
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {userDetail.groupScopes.length > 0 ? (
                    userDetail.groupScopes.map((g) => (
                      <Badge key={g} variant="secondary">
                        {GROUP_SCOPE_LABELS[g]}
                      </Badge>
                    ))
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Tidak ada
                    </span>
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-muted-foreground">
                  Asrama Efektif (
                  {effectiveAllDormitories
                    ? `Semua (${userDetail.dormitoryIds.length})`
                    : userDetail.dormitoryIds.length}
                  )
                </p>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {userDetail.dormitoryIds.length > 0 ? (
                    userDetail.dormitoryIds.map((dormId) => {
                      const dorm = dormitoryLookup.get(dormId)
                      return (
                        <Badge key={dormId} variant="outline" className="gap-1">
                          <Building2 aria-hidden="true" size={11} />
                          {dorm ? dorm.name : dormId.slice(0, 8)}
                        </Badge>
                      )
                    })
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Tidak ada
                    </span>
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs font-medium text-muted-foreground">
                  Permission Efektif ({userDetail.permissionIds.length})
                </p>
                <div className="mt-1.5 flex max-h-24 flex-wrap gap-1 overflow-y-auto">
                  {userDetail.permissionIds.length > 0 ? (
                    userDetail.permissionIds.map((permId) => {
                      const perm = permissionLookup.get(permId)
                      return (
                        <Badge
                          key={permId}
                          variant="outline"
                          className="font-mono text-[10px]"
                        >
                          {perm
                            ? formatPermissionKey(perm.resource, perm.action)
                            : permId.slice(0, 8)}
                        </Badge>
                      )
                    })
                  ) : (
                    <span className="text-xs text-muted-foreground">
                      Tidak ada
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          {teacherAssignment && (
            <div
              aria-label="Penugasan pengajar terkait"
              className="space-y-3 rounded-xl border border-border/80 bg-muted/20 p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <GraduationCap
                    aria-hidden="true"
                    size={15}
                    className="text-primary"
                  />
                  <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                    Penugasan Pengajar Terkait
                  </h3>
                </div>
                <Badge
                  variant={teacherAssignment.active ? 'secondary' : 'outline'}
                >
                  {teacherAssignment.active
                    ? 'Pengajar Aktif'
                    : 'Pengajar Nonaktif'}
                </Badge>
              </div>

              <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
                <div className="space-y-1.5">
                  <p className="text-xs font-medium text-foreground">
                    Terhubung ke data pengajar{' '}
                    <strong>{teacherAssignment.name}</strong>
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {teacherAssignment.dormitories.length > 0 ? (
                      teacherAssignment.dormitories.map((dorm) => (
                        <Badge
                          key={dorm.id}
                          variant="outline"
                          className="gap-1 text-xs"
                        >
                          <Building2 aria-hidden="true" size={11} />
                          {dorm.name} ({GROUP_SCOPE_LABELS[dorm.groupScope]})
                        </Badge>
                      ))
                    ) : (
                      <span className="text-xs text-muted-foreground">
                        Belum ada asrama mengajar dalam cakupan Anda.
                      </span>
                    )}
                    {teacherAssignment.outOfScopeDormitoryCount > 0 && (
                      <Badge variant="outline" className="text-xs">
                        +{teacherAssignment.outOfScopeDormitoryCount} asrama di
                        luar cakupan Anda
                      </Badge>
                    )}
                  </div>
                </div>

                {!isSelf &&
                  canEditUser &&
                  !selectedAllDormitories &&
                  teacherPrefillCandidate.dormitoryIds.length > 0 && (
                    <Button
                      type="button"
                      size="xs"
                      variant={
                        isTeacherAssignmentAlreadySelected
                          ? 'secondary'
                          : 'outline'
                      }
                      disabled={
                        anyMutationRunning || isTeacherAssignmentAlreadySelected
                      }
                      onClick={prefillTeacherAssignmentScope}
                    >
                      {isTeacherAssignmentAlreadySelected
                        ? 'Cakupan Pengajar Sudah Dipilih'
                        : 'Gunakan Asrama & Kelompok Pengajar'}
                    </Button>
                  )}
              </div>

              <p className="text-[11px] leading-relaxed text-muted-foreground">
                Penugasan asrama pengajar tidak otomatis memberi hak akses
                akun. Gunakan tombol di atas untuk menyalin pilihan kelompok dan
                asrama ke formulir, lalu klik <strong>Simpan Perubahan Akses</strong>.
              </p>
            </div>
          )}

          {/* Scope Review Panel (legacy inactive dormitory grants requiring explicit review) */}
          <div
            aria-label="Tinjauan hak asrama lama"
            className="space-y-3 rounded-xl border border-border/80 bg-muted/20 p-4"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-xs font-semibold tracking-wider text-muted-foreground uppercase">
                Tinjauan Hak Asrama Lama (scopeReview)
              </h3>
              <Badge variant="outline">{scopeReview.length} dalam cakupan Anda</Badge>
            </div>

            {scopeReview.length > 0 ? (
              <div className="space-y-3">
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Hak asrama legacy berikut belum aktif karena kelompok akun
                  belum ditetapkan. Hak lama tidak otomatis aktif saat kelompok
                  diubah. Pilih asrama secara eksplisit di bawah atau aktifkan
                  mode semua asrama lalu simpan untuk menyelesaikan catatan
                  terkait. Belum tersedia fitur untuk menolak/menutup catatan
                  tanpa pemberian akses.
                </p>
                <ul className="space-y-2">
                  {scopeReview.map((item) => {
                    const dorm = dormitoryLookup.get(item.dormitoryId)
                    const groupSelected = dorm
                      ? selectedGroups.includes(dorm.groupScope)
                      : false
                    const alreadyPicked = selectedDirectDormitories.includes(
                      item.dormitoryId,
                    )
                    return (
                      <li
                        key={item.dormitoryId}
                        className="flex flex-col justify-between gap-2 rounded-lg border border-amber-500/35 bg-amber-500/10 px-3 py-2.5 sm:flex-row sm:items-center"
                      >
                        <div className="space-y-0.5">
                          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-foreground">
                            <span>
                              {dorm ? dorm.name : item.dormitoryId}
                            </span>
                            {dorm && (
                              <Badge variant="outline" className="text-[10px]">
                                {GROUP_SCOPE_LABELS[dorm.groupScope]}
                              </Badge>
                            )}
                          </div>
                          <p className="text-[11px] text-muted-foreground">
                            {SCOPE_REVIEW_REASON_LABELS[item.reason]}
                          </p>
                        </div>

                        {!isSelf && canEditUser && !selectedAllDormitories && (
                          <div className="flex items-center gap-2">
                            {dorm && groupSelected ? (
                              <Button
                                type="button"
                                size="xs"
                                variant={alreadyPicked ? 'secondary' : 'outline'}
                                disabled={anyMutationRunning || alreadyPicked}
                                onClick={() =>
                                  assignReviewDormitory(item.dormitoryId)
                                }
                              >
                                {alreadyPicked
                                  ? 'Sudah Dipilih'
                                  : 'Pilih untuk Ditetapkan'}
                              </Button>
                            ) : (
                              <span className="text-[11px] text-muted-foreground">
                                {dorm
                                  ? `Pilih kelompok ${GROUP_SCOPE_LABELS[dorm.groupScope]} terlebih dahulu`
                                  : 'Di luar katalog asrama'}
                              </span>
                            )}
                          </div>
                        )}
                      </li>
                    )
                  })}
                </ul>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">
                Tidak ada catatan tinjauan hak asrama lama dalam cakupan Anda.
                Daftar kosong bukan bukti bahwa akun tidak memiliki catatan
                tinjauan di luar cakupan Anda.
              </p>
            )}
          </div>

          {isSelf && (
            <Alert className="border-amber-500/40 bg-amber-500/10">
              <ShieldAlert aria-hidden="true" />
              <AlertTitle>Perubahan Akses Diri Sendiri Diblokir</AlertTitle>
              <AlertDescription>
                Untuk mencegah eskalasi hak, role, kelompok, asrama, dan
                override permission milik akun Anda sendiri tidak dapat diubah
                melalui formulir ini.
              </AlertDescription>
            </Alert>
          )}

          {/* Direct assignments edit form */}
          <form onSubmit={(e) => void handleSaveAccess(e)} className="space-y-5">
            <div className="space-y-1.5 sm:max-w-sm">
              <Label htmlFor="access-role-select">Role Akun</Label>
              <Select
                value={selectedRoleId || '__none__'}
                onValueChange={(value) => {
                  if (value === null) {
                    return
                  }
                  setSelectedRoleId(value === '__none__' ? '' : value)
                }}
                disabled={anyMutationRunning || isSelf || !canEditUser}
              >
                <SelectTrigger
                  id="access-role-select"
                  className="w-full bg-background"
                >
                  <SelectValue>
                    {roleOptions.find((role) => role.id === selectedRoleId)
                      ?.name ?? 'Pilih role…'}
                  </SelectValue>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__none__">Pilih role…</SelectItem>
                  {roleOptions.map((role) => (
                    <SelectItem key={role.id} value={role.id}>
                      {role.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-foreground">
                Cakupan Kelompok (Putra / Putri)
              </legend>
              <div className="flex flex-wrap gap-3">
                {availableGroupOptions.map((group) => (
                  <div
                    key={group}
                    className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted/40"
                  >
                    <Checkbox
                      id={`user-detail-group-${group}`}
                      checked={selectedGroups.includes(group)}
                      onCheckedChange={() => toggleGroup(group)}
                      disabled={anyMutationRunning || isSelf || !canEditUser}
                    />
                    <label
                      htmlFor={`user-detail-group-${group}`}
                      className="cursor-pointer"
                    >
                      {GROUP_SCOPE_LABELS[group]}
                    </label>
                  </div>
                ))}
              </div>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-foreground">
                Mode Cakupan Asrama
              </legend>
              <div className="rounded-xl border border-border/80 bg-muted/25 p-3.5">
                <div className="flex items-start gap-2.5 text-sm">
                  <Checkbox
                    id="user-detail-all-dormitories"
                    className="mt-0.5"
                    checked={selectedAllDormitories}
                    onCheckedChange={(checked) =>
                      toggleAllDormitories(Boolean(checked))
                    }
                    disabled={
                      anyMutationRunning ||
                      isSelf ||
                      !canEditUser ||
                      !actorAllDormitories
                    }
                  />
                  <label
                    htmlFor="user-detail-all-dormitories"
                    className="cursor-pointer"
                  >
                    <span className="font-medium text-foreground">
                      Mode semua asrama (otomatis mencakup asrama baru)
                    </span>
                    <span className="mt-0.5 block text-xs text-muted-foreground">
                      {actorAllDormitories
                        ? 'Mewajibkan kedua kelompok (Putra dan Putri) dan menyelesaikan seluruh catatan tinjauan target. Bukan permission wildcard atau hak khusus UKS.'
                        : 'Hanya admin bermode cakupan penuh yang dapat memberikan atau mengubah mode semua asrama.'}
                    </span>
                  </label>
                </div>
              </div>
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="text-sm font-medium text-foreground">
                Asrama Akun (
                {selectedAllDormitories
                  ? 'Semua asrama otomatis'
                  : `${selectedDirectDormitories.length} dipilih`}
                )
              </legend>
              <p className="text-xs text-muted-foreground">
                Role tidak lagi menetapkan asrama. Hanya asrama yang cocok
                dengan kelompok terpilih yang dapat ditetapkan pada akun.
              </p>
              {selectedAllDormitories ? (
                <p className="rounded-lg border border-border/80 bg-muted/30 p-3 text-xs text-muted-foreground">
                  Mode semua asrama aktif — akun mencakup seluruh asrama saat
                  ini maupun asrama baru secara otomatis tanpa perlu memilih
                  daftar asrama satu per satu.
                </p>
              ) : selectedGroups.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Pilih minimal satu kelompok (Putra atau Putri) terlebih dahulu
                  untuk memilih asrama akun.
                </p>
              ) : matchingDormitories.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Tidak ada asrama dalam kewenangan Anda untuk kelompok yang
                  dipilih.
                </p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {matchingDormitories.map((dorm) => (
                    <div
                      key={dorm.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted/40"
                    >
                      <span className="flex items-center gap-2">
                        <Checkbox
                          id={`user-detail-dorm-${dorm.id}`}
                          checked={selectedDirectDormitories.includes(dorm.id)}
                          onCheckedChange={() => toggleDirectDormitory(dorm.id)}
                          disabled={
                            anyMutationRunning || isSelf || !canEditUser
                          }
                        />
                        <label
                          htmlFor={`user-detail-dorm-${dorm.id}`}
                          className="cursor-pointer font-medium"
                        >
                          {dorm.name}
                        </label>
                      </span>
                      <Badge variant="outline" className="text-[10px]">
                        {GROUP_SCOPE_LABELS[dorm.groupScope]}
                      </Badge>
                    </div>
                  ))}
                </div>
              )}
            </fieldset>

            <GroupedPermissionOverrides
              permissions={permissions}
              overrideMap={overrideMap}
              disabled={anyMutationRunning || isSelf || !canEditUser}
              searchAriaLabel="Saring permission override"
              emptyMessage="Tidak ada permission dalam katalog yang dapat diatur."
              onChangeChoice={setOverrideChoice}
              onResetGroup={resetOverrideGroup}
            />

            {!isSelf && canEditUser && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                <div className="flex items-start gap-2">
                  <Checkbox
                    id="user-detail-confirm-access-revocation"
                    className="mt-0.5"
                    checked={confirmAccessRevocation}
                    onCheckedChange={(checked) =>
                      setConfirmAccessRevocation(Boolean(checked))
                    }
                    disabled={anyMutationRunning}
                  />
                  <label
                    htmlFor="user-detail-confirm-access-revocation"
                    className="cursor-pointer"
                  >
                    Saya memahami penyimpanan ini mengganti seluruh role,
                    kelompok, asrama langsung, dan override akun serta{' '}
                    <strong>mencabut seluruh sesi aktif akun sasaran</strong>.
                  </label>
                </div>
              </div>
            )}

            <Button
              type="submit"
              disabled={anyMutationRunning || isSelf || !canEditUser}
            >
              {isSavingAccess ? (
                <>
                  <Loader2
                    aria-hidden="true"
                    size={15}
                    className="animate-spin"
                  />
                  Menyimpan Hak Akses…
                </>
              ) : (
                <>
                  <Save aria-hidden="true" size={15} />
                  Simpan Perubahan Akses
                </>
              )}
            </Button>
          </form>
        </CardContent>
      </Card>
    </section>
  )
}
