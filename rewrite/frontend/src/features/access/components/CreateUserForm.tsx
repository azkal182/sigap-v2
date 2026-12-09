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
  GROUP_SCOPE_LABELS,
  GROUP_SCOPE_OPTIONS,
  type CreateUserFormValues,
} from '../schemas/access-schemas'
import type { OverrideChoice } from '../schemas/permission-groups'
import {
  AccessFeedbackAlert,
  type MutationFeedback,
} from './AccessFeedbackAlert'
import { GroupedPermissionOverrides } from './GroupedPermissionOverrides'

export interface CreateUserFormProps {
  roles: AdminRoleSummary[]
  permissions: AccessPermission[]
  dormitories: AccessDormitory[]
  actorGroupScopes: GroupScope[]
  actorAllDormitories: boolean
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
  actorAllDormitories,
  canViewUsers,
  initialFeedback = null,
  onCreated,
  onUnauthenticated,
}: CreateUserFormProps) {
  const [showPassword, setShowPassword] = useState(false)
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
      allDormitories: false,
      dormitoryIds: [],
      enabled: false,
    },
  })

  const watchedGroups = useWatch({ control, name: 'groups' })
  const selectedGroups = useMemo(() => watchedGroups ?? [], [watchedGroups])
  const selectedRoleId = useWatch({ control, name: 'roleId' }) ?? ''
  const selectedRoleName = useMemo(
    () => roles.find((role) => role.id === selectedRoleId)?.name ?? null,
    [roles, selectedRoleId],
  )
  const selectedAllDormitories =
    useWatch({ control, name: 'allDormitories' }) ?? false
  const selectedDormitories = useWatch({ control, name: 'dormitoryIds' }) ?? []
  const passwordValue = useWatch({ control, name: 'password' }) ?? ''
  const enabledValue = useWatch({ control, name: 'enabled' }) ?? false

  const availableGroupOptions = useMemo(() => {
    if (actorGroupScopes.length > 0) {
      return GROUP_SCOPE_OPTIONS.filter((g) => actorGroupScopes.includes(g))
    }
    return [...GROUP_SCOPE_OPTIONS]
  }, [actorGroupScopes])

  const matchingDormitories = useMemo(
    () =>
      dormitories.filter((dorm) => selectedGroups.includes(dorm.groupScope)),
    [dormitories, selectedGroups],
  )

  const toggleGroup = (group: GroupScope) => {
    const next = selectedGroups.includes(group)
      ? selectedGroups.filter((item) => item !== group)
      : [...selectedGroups, group]
    setValue('groups', next, { shouldValidate: true })
    const allowedDormIds = new Set(
      dormitories
        .filter((dorm) => next.includes(dorm.groupScope))
        .map((dorm) => dorm.id),
    )
    const prunedDormitories = selectedDormitories.filter((id) =>
      allowedDormIds.has(id),
    )
    if (prunedDormitories.length !== selectedDormitories.length) {
      setValue('dormitoryIds', prunedDormitories, { shouldValidate: true })
    }
  }

  const toggleAllDormitories = (checked: boolean) => {
    if (!actorAllDormitories && checked) {
      return
    }
    setValue('allDormitories', checked, { shouldValidate: true })
    if (checked) {
      setValue('dormitoryIds', [], { shouldValidate: true })
    }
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

  const resetOverrideGroup = (permissionIds: string[]) => {
    setOverrideMap((prev) => {
      const next = { ...prev }
      for (const id of permissionIds) {
        delete next[id]
      }
      return next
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

    const allowedDormIds = new Set(
      dormitories
        .filter((dorm) => values.groups.includes(dorm.groupScope))
        .map((dorm) => dorm.id),
    )
    const effectiveDormitoryIds = values.allDormitories
      ? []
      : values.dormitoryIds.filter((id) => allowedDormIds.has(id))

    try {
      const response = await createAdminUser(
        {
          username: values.username,
          name: values.name.trim(),
          password: values.password,
          roleId: values.roleId,
          groups: values.groups,
          allDormitories: values.allDormitories,
          dormitoryIds: effectiveDormitoryIds,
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
            <Select
              value={selectedRoleId || '__none__'}
              onValueChange={(value) => {
                if (value === null) {
                  return
                }
                setValue('roleId', value === '__none__' ? '' : value, {
                  shouldValidate: true,
                })
              }}
              disabled={isSubmitting || roles.length === 0}
            >
              <SelectTrigger
                id="create-user-role"
                className="w-full bg-background"
                aria-invalid={Boolean(errors.roleId)}
                aria-describedby={
                  errors.roleId ? 'create-user-role-error' : undefined
                }
              >
                <SelectValue>{selectedRoleName ?? 'Pilih role…'}</SelectValue>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="__none__">Pilih role…</SelectItem>
                {roles.map((role) => (
                  <SelectItem key={role.id} value={role.id}>
                    {role.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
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
            <div className="flex items-start gap-2.5 text-sm">
              <Checkbox
                id="create-user-enabled"
                className="mt-0.5"
                checked={Boolean(enabledValue)}
                onCheckedChange={(checked) =>
                  setValue('enabled', Boolean(checked), {
                    shouldValidate: true,
                  })
                }
                disabled={isSubmitting}
              />
              <label htmlFor="create-user-enabled" className="cursor-pointer">
                <span className="font-medium text-foreground">
                  Aktifkan akun segera setelah dibuat
                </span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {enabledValue
                    ? 'Akun akan langsung berstatus Aktif dan dapat login dengan kredensial di atas.'
                    : 'Bawaan aman: akun dibuat Nonaktif dan belum bisa login sampai diaktifkan secara eksplisit.'}
                </span>
              </label>
            </div>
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
                <div
                  key={group}
                  className="flex items-center gap-2 rounded-lg border border-border px-3 py-2 text-sm hover:bg-muted/40"
                >
                  <Checkbox
                    id={`create-user-group-${group}`}
                    checked={selectedGroups.includes(group)}
                    onCheckedChange={() => toggleGroup(group)}
                    disabled={isSubmitting}
                  />
                  <label
                    htmlFor={`create-user-group-${group}`}
                    className="cursor-pointer"
                  >
                    {GROUP_SCOPE_LABELS[group]}
                  </label>
                </div>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-2.5">
            <legend className="text-sm font-medium text-foreground">
              Mode Cakupan Asrama
            </legend>
            <div className="rounded-xl border border-border/80 bg-muted/25 p-3.5">
              <div className="flex items-start gap-2.5 text-sm">
                <Checkbox
                  id="create-user-all-dormitories"
                  className="mt-0.5"
                  checked={selectedAllDormitories}
                  onCheckedChange={(checked) =>
                    toggleAllDormitories(Boolean(checked))
                  }
                  disabled={isSubmitting || !actorAllDormitories}
                />
                <label
                  htmlFor="create-user-all-dormitories"
                  className="cursor-pointer"
                >
                  <span className="font-medium text-foreground">
                    Mode semua asrama (otomatis mencakup asrama baru)
                  </span>
                  <span className="mt-0.5 block text-xs text-muted-foreground">
                    {actorAllDormitories
                      ? 'Mewajibkan kedua kelompok (Putra dan Putri). Bukan permission wildcard dan tidak memberikan hak khusus UKS.'
                      : 'Hanya admin dengan mode cakupan penuh yang dapat memberikan mode semua asrama.'}
                  </span>
                </label>
              </div>
              {errors.allDormitories?.message && (
                <p className="mt-2 text-xs font-medium text-destructive">
                  {errors.allDormitories.message}
                </p>
              )}
            </div>
          </fieldset>

          <fieldset className="space-y-2.5">
            <legend className="text-sm font-medium text-foreground">
              Cakupan Asrama Akun (
              {selectedAllDormitories
                ? 'Semua asrama otomatis'
                : `${selectedDormitories.length} dipilih`}
              )
            </legend>
            {selectedAllDormitories ? (
              <p className="rounded-lg border border-border/80 bg-muted/30 p-3 text-xs text-muted-foreground">
                Mode semua asrama aktif — akun akan otomatis mencakup seluruh
                asrama saat ini maupun asrama baru pada kelompok Putra &amp;
                Putri tanpa memilih UUID asrama satu per satu.
              </p>
            ) : selectedGroups.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Pilih minimal satu kelompok (Putra atau Putri) terlebih dahulu
                untuk menampilkan pilihan asrama yang sesuai.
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
                        id={`create-user-dorm-${dorm.id}`}
                        checked={selectedDormitories.includes(dorm.id)}
                        onCheckedChange={() => toggleDormitory(dorm.id)}
                        disabled={isSubmitting}
                      />
                      <label
                        htmlFor={`create-user-dorm-${dorm.id}`}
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
            disabled={isSubmitting}
            searchAriaLabel="Saring daftar permission"
            emptyMessage="Tidak ada permission dalam kewenangan Anda untuk diatur sebagai override."
            onChangeChoice={setOverrideChoice}
            onResetGroup={resetOverrideGroup}
          />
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
