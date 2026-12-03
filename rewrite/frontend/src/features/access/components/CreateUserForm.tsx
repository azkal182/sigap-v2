import { zodResolver } from '@hookform/resolvers/zod'
import {
  ArrowLeft,
  Eye,
  EyeOff,
  Loader2,
  ShieldAlert,
  UserPlus,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { Link } from 'react-router'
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
import { ApiClientError } from '@/lib/api-client'
import {
  createAdminUser,
  type AccessDormitory,
  type AccessPermission,
  type AdminRoleSummary,
  type GroupScope,
  type PermissionOverride,
} from '../api/access'
import {
  byteLength,
  createUserFormSchema,
  formatPermissionKey,
  GROUP_SCOPE_LABELS,
  GROUP_SCOPE_OPTIONS,
  type CreateUserFormValues,
} from '../schemas/access-schemas'
import {
  AccessFeedbackAlert,
  type MutationFeedback,
} from './AccessFeedbackAlert'

type OverrideChoice = 'inherit' | 'allow' | 'deny'

export interface CreateUserFormProps {
  roles: AdminRoleSummary[]
  permissions: AccessPermission[]
  dormitories: AccessDormitory[]
  actorGroupScopes: GroupScope[]
  canViewUsers: boolean
  initialFeedback?: MutationFeedback | null
  onCreated: (userId: string, requestId: string | null) => void
  onUnauthenticated: () => void
}

export function CreateUserForm({
  roles,
  permissions,
  dormitories,
  actorGroupScopes,
  canViewUsers,
  initialFeedback = null,
  onCreated,
  onUnauthenticated,
}: CreateUserFormProps) {
  const [showPassword, setShowPassword] = useState(false)
  const [permissionSearch, setPermissionSearch] = useState('')
  const [overrideMap, setOverrideMap] = useState<Record<string, OverrideChoice>>(
    {},
  )
  const [feedback, setFeedback] = useState<MutationFeedback | null>(
    initialFeedback,
  )
  const [isSubmitting, setIsSubmitting] = useState(false)

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)

  useEffect(() => {
    mountedRef.current = true
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
    }
  }, [])

  const {
    register,
    handleSubmit,
    setValue,
    control,
    formState: { errors },
  } = useForm<CreateUserFormValues>({
    resolver: zodResolver(createUserFormSchema),
    defaultValues: {
      username: '',
      name: '',
      password: '',
      roleId: roles[0]?.id ?? '',
      groups: [],
      dormitoryIds: [],
      enabled: false,
    },
  })

  const selectedGroups = useWatch({ control, name: 'groups' }) ?? []
  const selectedDormitories = useWatch({ control, name: 'dormitoryIds' }) ?? []
  const passwordValue = useWatch({ control, name: 'password' }) ?? ''
  const enabledValue = useWatch({ control, name: 'enabled' }) ?? false

  const availableGroupOptions = useMemo(() => {
    if (actorGroupScopes.length > 0) {
      return GROUP_SCOPE_OPTIONS.filter((g) => actorGroupScopes.includes(g))
    }
    return [...GROUP_SCOPE_OPTIONS]
  }, [actorGroupScopes])

  const filteredPermissions = useMemo(() => {
    const keyword = permissionSearch.trim().toLowerCase()
    if (!keyword) {
      return permissions
    }
    return permissions.filter((p) =>
      formatPermissionKey(p.resource, p.action).toLowerCase().includes(keyword),
    )
  }, [permissions, permissionSearch])

  const toggleGroup = (group: GroupScope) => {
    const next = selectedGroups.includes(group)
      ? selectedGroups.filter((item) => item !== group)
      : [...selectedGroups, group]
    setValue('groups', next, { shouldValidate: true })
  }

  const toggleDormitory = (dormId: string) => {
    const next = selectedDormitories.includes(dormId)
      ? selectedDormitories.filter((item) => item !== dormId)
      : [...selectedDormitories, dormId]
    setValue('dormitoryIds', next, { shouldValidate: true })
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

  const onSubmit = async (values: CreateUserFormValues) => {
    if (isSubmitting) {
      return
    }
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsSubmitting(true)
    setFeedback(null)

    const permissionOverrides: PermissionOverride[] = Object.entries(
      overrideMap,
    )
      .filter(([, choice]) => choice === 'allow' || choice === 'deny')
      .map(([permissionId, choice]) => ({
        permissionId,
        allow: choice === 'allow',
      }))

    try {
      const response = await createAdminUser(
        {
          username: values.username,
          name: values.name.trim(),
          password: values.password,
          roleId: values.roleId,
          groups: values.groups,
          dormitoryIds: values.dormitoryIds,
          permissionOverrides,
          enabled: values.enabled,
        },
        controller.signal,
      )
      if (!mountedRef.current || controllerRef.current !== controller) {
        return
      }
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
            ? 'Username sudah digunakan oleh akun lain. Gunakan username yang berbeda.'
            : error.status === 429
              ? 'Terlalu banyak pembuatan akun dalam waktu singkat. Coba lagi beberapa saat lagi.'
              : error.message
        setFeedback({
          kind: 'error',
          title: 'Gagal Membuat Akun',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        setFeedback({
          kind: 'error',
          title: 'Gagal Membuat Akun',
          message: 'Terjadi gangguan saat menghubungi server.',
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
    <form
      onSubmit={(e) => void handleSubmit(onSubmit)(e)}
      noValidate
      className="space-y-6"
    >
      <div>
        <Link
          to={canViewUsers ? '/admin/users' : '/'}
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          <ArrowLeft aria-hidden="true" size={14} />
          {canViewUsers ? 'Kembali ke Daftar Akun' : 'Kembali ke Ringkasan'}
        </Link>
      </div>

      <AccessFeedbackAlert feedback={feedback} />

      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <UserPlus aria-hidden="true" size={20} />
            </div>
            <div>
              <CardTitle>Identitas & Kredensial Awal</CardTitle>
              <CardDescription>
                Akun baru secara bawaan dibuat berstatus <strong>Nonaktif</strong>{' '}
                agar tidak langsung dapat login sebelum ditinjau.
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="grid gap-4 pt-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label htmlFor="create-user-name">Nama Lengkap</Label>
            <Input
              id="create-user-name"
              type="text"
              placeholder="Contoh: Ustadz Hasan"
              aria-invalid={Boolean(errors.name)}
              aria-describedby={errors.name ? 'create-user-name-error' : undefined}
              disabled={isSubmitting}
              {...register('name')}
            />
            {errors.name?.message && (
              <p
                id="create-user-name-error"
                className="text-xs font-medium text-destructive"
              >
                {errors.name.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="create-user-username">Username</Label>
            <Input
              id="create-user-username"
              type="text"
              autoComplete="off"
              placeholder="Tanpa spasi di awal/akhir"
              aria-invalid={Boolean(errors.username)}
              aria-describedby={
                errors.username ? 'create-user-username-error' : undefined
              }
              disabled={isSubmitting}
              {...register('username')}
            />
            {errors.username?.message && (
              <p
                id="create-user-username-error"
                className="text-xs font-medium text-destructive"
              >
                {errors.username.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="create-user-password">
              Password Awal (8–72 byte)
            </Label>
            <div className="relative flex items-center gap-2">
              <Input
                id="create-user-password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                placeholder="Minimal 8 byte, maksimal 72 byte"
                aria-invalid={Boolean(errors.password)}
                aria-describedby="create-user-password-help"
                disabled={isSubmitting}
                {...register('password')}
              />
              <Button
                type="button"
                size="icon-sm"
                variant="outline"
                aria-label={
                  showPassword ? 'Sembunyikan password' : 'Tampilkan password'
                }
                onClick={() => setShowPassword((prev) => !prev)}
                disabled={isSubmitting}
              >
                {showPassword ? (
                  <EyeOff aria-hidden="true" size={15} />
                ) : (
                  <Eye aria-hidden="true" size={15} />
                )}
              </Button>
            </div>
            <p
              id="create-user-password-help"
              className="text-[11px] text-muted-foreground"
            >
              Panjang saat ini: {byteLength(passwordValue)} byte. Password tidak
              pernah ditampilkan ulang setelah disimpan.
            </p>
            {errors.password?.message && (
              <p className="text-xs font-medium text-destructive">
                {errors.password.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="create-user-role">Role</Label>
            <select
              id="create-user-role"
              className="flex h-9 w-full rounded-lg border border-input bg-background px-2.5 py-1 text-sm text-foreground transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-not-allowed disabled:opacity-50"
              aria-invalid={Boolean(errors.roleId)}
              aria-describedby={
                errors.roleId ? 'create-user-role-error' : undefined
              }
              disabled={isSubmitting || roles.length === 0}
              {...register('roleId')}
            >
              <option value="">Pilih role…</option>
              {roles.map((role) => (
                <option key={role.id} value={role.id}>
                  {role.name}
                </option>
              ))}
            </select>
            {errors.roleId?.message && (
              <p
                id="create-user-role-error"
                className="text-xs font-medium text-destructive"
              >
                {errors.roleId.message}
              </p>
            )}
            {roles.length === 0 && (
              <p className="text-xs text-muted-foreground">
                Tidak ada role dalam kewenangan Anda yang dapat ditetapkan.
              </p>
            )}
          </div>

          <div className="rounded-xl border border-border/80 bg-muted/25 p-3.5 sm:col-span-2">
            <label className="flex cursor-pointer items-start gap-2.5 text-sm">
              <input
                type="checkbox"
                className="mt-0.5 size-4 rounded border-input accent-primary"
                disabled={isSubmitting}
                {...register('enabled')}
              />
              <span>
                <span className="font-medium text-foreground">
                  Aktifkan akun segera setelah dibuat
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {enabledValue
                    ? 'Akun akan langsung berstatus Aktif dan dapat login dengan kredensial di atas.'
                    : 'Bawaan aman: akun dibuat Nonaktif dan belum bisa login sampai diaktifkan secara eksplisit.'}
                </span>
              </span>
            </label>
          </div>
        </CardContent>
      </Card>

      <Card className="shadow-sm">
        <CardHeader className="border-b border-border/70 pb-4">
          <CardTitle>Cakupan Kelompok, Asrama & Override Permission</CardTitle>
          <CardDescription>
            Hanya kelompok, asrama, dan permission yang termasuk kewenangan Anda
            yang dapat diberikan.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6 pt-4">
          <fieldset className="space-y-2.5">
            <legend className="text-sm font-medium text-foreground">
              Cakupan Kelompok (Putra / Putri)
            </legend>
            <div className="flex flex-wrap gap-3">
              {availableGroupOptions.map((group) => (
                <label
                  key={group}
                  className="flex cursor-pointer items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted/40"
                >
                  <input
                    type="checkbox"
                    className="size-4 accent-primary"
                    checked={selectedGroups.includes(group)}
                    onChange={() => toggleGroup(group)}
                    disabled={isSubmitting}
                  />
                  <span>{GROUP_SCOPE_LABELS[group]}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-2.5">
            <legend className="text-sm font-medium text-foreground">
              Cakupan Asrama Langsung ({selectedDormitories.length} dipilih)
            </legend>
            {dormitories.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Tidak ada asrama dalam kewenangan Anda.
              </p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                {dormitories.map((dorm) => (
                  <label
                    key={dorm.id}
                    className="flex cursor-pointer items-center justify-between gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted/40"
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        className="size-4 accent-primary"
                        checked={selectedDormitories.includes(dorm.id)}
                        onChange={() => toggleDormitory(dorm.id)}
                        disabled={isSubmitting}
                      />
                      <span className="font-medium">{dorm.name}</span>
                    </span>
                    <Badge variant="outline" className="text-[10px]">
                      {GROUP_SCOPE_LABELS[dorm.groupScope]}
                    </Badge>
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <fieldset className="space-y-3">
            <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
              <legend className="text-sm font-medium text-foreground">
                Override Permission Langsung ({Object.keys(overrideMap).length}{' '}
                diatur)
              </legend>
              <Input
                type="search"
                value={permissionSearch}
                onChange={(e) => setPermissionSearch(e.target.value)}
                placeholder="Saring permission (mis. student:view)…"
                aria-label="Saring daftar permission"
                className="h-8 sm:w-64"
                disabled={isSubmitting}
              />
            </div>

            {permissions.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Tidak ada permission dalam kewenangan Anda untuk diatur sebagai
                override.
              </p>
            ) : (
              <div className="max-h-72 space-y-1.5 overflow-y-auto rounded-xl border border-border p-3">
                {filteredPermissions.map((perm) => {
                  const key = formatPermissionKey(perm.resource, perm.action)
                  const value = overrideMap[perm.id] ?? 'inherit'
                  return (
                    <div
                      key={perm.id}
                      className="flex flex-col justify-between gap-2 rounded-lg border border-border/60 bg-muted/20 px-3 py-2 sm:flex-row sm:items-center"
                    >
                      <span className="font-mono text-xs font-medium text-foreground">
                        {key}
                      </span>
                      <select
                        aria-label={`Override ${key}`}
                        value={value}
                        onChange={(e) =>
                          setOverrideChoice(
                            perm.id,
                            e.target.value as OverrideChoice,
                          )
                        }
                        disabled={isSubmitting}
                        className="h-8 rounded-md border border-input bg-background px-2 text-xs text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50"
                      >
                        <option value="inherit">Ikuti Role</option>
                        <option value="allow">Izinkan (Grant)</option>
                        <option value="deny">Tolak (Deny)</option>
                      </select>
                    </div>
                  )
                })}
              </div>
            )}
          </fieldset>
        </CardContent>

        <CardFooter className="flex flex-wrap items-center justify-between gap-3">
          <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
            <ShieldAlert aria-hidden="true" size={14} />
            Validasi cakupan dan hak efektif ditegakkan ulang oleh server.
          </p>
          <Button type="submit" disabled={isSubmitting || roles.length === 0}>
            {isSubmitting ? (
              <>
                <Loader2 aria-hidden="true" size={15} className="animate-spin" />
                Menyimpan Akun…
              </>
            ) : (
              <>
                <UserPlus aria-hidden="true" size={15} />
                Simpan Akun Baru
              </>
            )}
          </Button>
        </CardFooter>
      </Card>
    </form>
  )
}
