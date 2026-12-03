import { zodResolver } from '@hookform/resolvers/zod'
import {
  AlertTriangle,
  ArrowLeft,
  Loader2,
  Lock,
  Save,
  Shield,
  Trash2,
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
import { ApiClientError } from '@/lib/api-client'
import {
  createAdminRole,
  deleteAdminRole,
  updateAdminRole,
  type AccessDormitory,
  type AccessPermission,
  type RoleDetail,
} from '../api/access'
import {
  formatPermissionKey,
  GROUP_SCOPE_LABELS,
  saveRoleFormSchema,
  type SaveRoleFormValues,
} from '../schemas/access-schemas'
import {
  AccessFeedbackAlert,
  type MutationFeedback,
} from './AccessFeedbackAlert'

export interface RoleFormPanelProps {
  mode: 'create' | 'edit'
  roleDetail?: RoleDetail
  detailRequestId?: string | null
  currentUserRoleId: string | null
  permissions: AccessPermission[]
  dormitories: AccessDormitory[]
  canSubmit: boolean
  canDelete: boolean
  banner: MutationFeedback | null
  onBannerChange: (feedback: MutationFeedback | null) => void
  onSaved: (roleId: string, requestId: string | null) => void | Promise<void>
  onDeleted?: (requestId: string | null) => void
  onUnauthenticated: () => void
}

export function RoleFormPanel({
  mode,
  roleDetail,
  detailRequestId = null,
  currentUserRoleId,
  permissions,
  dormitories,
  canSubmit,
  canDelete,
  banner,
  onBannerChange,
  onSaved,
  onDeleted,
  onUnauthenticated,
}: RoleFormPanelProps) {
  const isEdit = mode === 'edit' && Boolean(roleDetail)
  const isProtectedLegacy = isEdit && roleDetail?.editable === false
  const isOwnRole = isEdit && roleDetail?.id === currentUserRoleId
  const readOnly = isProtectedLegacy || isOwnRole || !canSubmit

  const [permissionSearch, setPermissionSearch] = useState('')
  const [confirmRoleRevocation, setConfirmRoleRevocation] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [isSaving, setIsSaving] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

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
  } = useForm<SaveRoleFormValues>({
    resolver: zodResolver(saveRoleFormSchema),
    defaultValues: {
      name: roleDetail?.name ?? '',
      permissionIds: roleDetail?.permissionIds ?? [],
      dormitoryIds: roleDetail?.dormitoryIds ?? [],
    },
  })

  const selectedPermissions =
    useWatch({ control, name: 'permissionIds' }) ?? []
  const selectedDormitories =
    useWatch({ control, name: 'dormitoryIds' }) ?? []

  const filteredPermissions = useMemo(() => {
    const keyword = permissionSearch.trim().toLowerCase()
    if (!keyword) {
      return permissions
    }
    return permissions.filter((perm) =>
      formatPermissionKey(perm.resource, perm.action)
        .toLowerCase()
        .includes(keyword),
    )
  }, [permissions, permissionSearch])

  const togglePermission = (permissionId: string) => {
    const next = selectedPermissions.includes(permissionId)
      ? selectedPermissions.filter((id) => id !== permissionId)
      : [...selectedPermissions, permissionId]
    setValue('permissionIds', next, { shouldValidate: true })
  }

  const toggleDormitory = (dormId: string) => {
    const next = selectedDormitories.includes(dormId)
      ? selectedDormitories.filter((id) => id !== dormId)
      : [...selectedDormitories, dormId]
    setValue('dormitoryIds', next, { shouldValidate: true })
  }

  const anyBusy = isSaving || isDeleting

  const onSubmit = async (values: SaveRoleFormValues) => {
    if (anyBusy || readOnly) {
      return
    }
    if (isEdit && !confirmRoleRevocation) {
      onBannerChange({
        kind: 'error',
        title: 'Konfirmasi Diperlukan',
        message:
          'Centang konfirmasi dampak pencabutan sesi sebelum menyimpan perubahan role.',
        code: 'CONFIRMATION_REQUIRED',
      })
      return
    }

    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsSaving(true)
    onBannerChange(null)

    const payload = {
      name: values.name.trim(),
      permissionIds: Array.from(new Set(values.permissionIds)),
      dormitoryIds: Array.from(new Set(values.dormitoryIds)),
    }

    try {
      const response =
        isEdit && roleDetail
          ? await updateAdminRole(roleDetail.id, payload, controller.signal)
          : await createAdminRole(payload, controller.signal)
      if (!mountedRef.current || controllerRef.current !== controller) {
        return
      }
      setConfirmRoleRevocation(false)
      await onSaved(response.data.id, response.meta.requestId || null)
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
            ? 'Nama role sudah digunakan. Gunakan nama role yang berbeda.'
            : error.message
        onBannerChange({
          kind: 'error',
          title: isEdit ? 'Gagal Memperbarui Role' : 'Gagal Membuat Role',
          message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        onBannerChange({
          kind: 'error',
          title: isEdit ? 'Gagal Memperbarui Role' : 'Gagal Membuat Role',
          message: 'Terjadi gangguan saat menghubungi server.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
      }
      if (mountedRef.current) {
        setIsSaving(false)
      }
    }
  }

  const handleDelete = async () => {
    if (!isEdit || !roleDetail || anyBusy || isProtectedLegacy || isOwnRole) {
      return
    }
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setIsDeleting(true)
    onBannerChange(null)
    try {
      const response = await deleteAdminRole(roleDetail.id, controller.signal)
      if (!mountedRef.current || controllerRef.current !== controller) {
        return
      }
      onDeleted?.(response.meta.requestId || null)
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
        onBannerChange({
          kind: 'error',
          title: 'Gagal Menghapus Role',
          message:
            error.status === 403
              ? 'Role tidak dapat dihapus (mungkin masih digunakan oleh akun, dilindungi, atau di luar kewenangan Anda).'
              : error.message,
          code: error.code,
          requestId: error.requestId,
        })
      } else {
        onBannerChange({
          kind: 'error',
          title: 'Gagal Menghapus Role',
          message: 'Terjadi gangguan saat menghubungi server.',
          code: 'SERVICE_UNAVAILABLE',
        })
      }
    } finally {
      if (controllerRef.current === controller) {
        controllerRef.current = null
      }
      if (mountedRef.current) {
        setIsDeleting(false)
      }
    }
  }

  return (
    <section aria-label="Formulir administrasi role" className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/admin/roles"
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          <ArrowLeft aria-hidden="true" size={14} />
          Kembali ke Daftar Role
        </Link>
        {detailRequestId && (
          <span className="font-mono text-xs text-muted-foreground">
            ID permintaan: {detailRequestId}
          </span>
        )}
      </div>

      <AccessFeedbackAlert feedback={banner} />

      {isProtectedLegacy && (
        <Alert className="border-amber-500/40 bg-amber-500/10">
          <Lock aria-hidden="true" />
          <AlertTitle>Role Legacy Dilindungi (Read-Only)</AlertTitle>
          <AlertDescription>
            Role ini ditandai <code className="font-mono">editable=false</code>{' '}
            dan tidak dapat diubah atau dihapus melalui API.
          </AlertDescription>
        </Alert>
      )}

      {isOwnRole && (
        <Alert className="border-amber-500/40 bg-amber-500/10">
          <Lock aria-hidden="true" />
          <AlertTitle>Role Milik Anda Sendiri Tidak Dapat Diubah</AlertTitle>
          <AlertDescription>
            Untuk mencegah eskalasi hak, role yang sedang dipakai oleh akun Anda
            sendiri tidak dapat diubah atau dihapus.
          </AlertDescription>
        </Alert>
      )}

      <form
        onSubmit={(e) => void handleSubmit(onSubmit)(e)}
        noValidate
        className="space-y-6"
      >
        <Card className="shadow-sm">
          <CardHeader className="border-b border-border/70 pb-4">
            <div className="flex items-center gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
                <Shield aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>
                    {isEdit ? `Konfigurasi Role: ${roleDetail?.name}` : 'Role Operasional Baru'}
                  </CardTitle>
                  {isEdit && roleDetail && (
                    <Badge
                      variant={roleDetail.editable ? 'secondary' : 'outline'}
                    >
                      {roleDetail.editable ? 'Dapat Diubah' : 'Dilindungi'}
                    </Badge>
                  )}
                </div>
                <CardDescription>
                  Hanya permission dan asrama yang berada dalam kewenangan Anda
                  yang dapat disertakan pada role.
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="space-y-6 pt-4">
            <div className="space-y-1.5 sm:max-w-md">
              <Label htmlFor="role-name-input">Nama Role</Label>
              <Input
                id="role-name-input"
                type="text"
                placeholder="Contoh: KOORDINATOR_PUTRA"
                aria-invalid={Boolean(errors.name)}
                aria-describedby={errors.name ? 'role-name-error' : undefined}
                disabled={anyBusy || readOnly}
                {...register('name')}
              />
              {errors.name?.message && (
                <p
                  id="role-name-error"
                  className="text-xs font-medium text-destructive"
                >
                  {errors.name.message}
                </p>
              )}
            </div>

            <fieldset className="space-y-3">
              <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                <legend className="text-sm font-medium text-foreground">
                  Permission Role ({selectedPermissions.length} dipilih)
                </legend>
                <Input
                  type="search"
                  value={permissionSearch}
                  onChange={(e) => setPermissionSearch(e.target.value)}
                  placeholder="Saring permission…"
                  aria-label="Saring permission role"
                  className="h-8 sm:w-64"
                  disabled={anyBusy}
                />
              </div>

              {permissions.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Tidak ada permission dalam katalog yang dapat dipilih.
                </p>
              ) : (
                <div className="grid max-h-72 gap-2 overflow-y-auto rounded-xl border border-border p-3 sm:grid-cols-2 lg:grid-cols-3">
                  {filteredPermissions.map((perm) => {
                    const key = formatPermissionKey(perm.resource, perm.action)
                    return (
                      <label
                        key={perm.id}
                        className="flex cursor-pointer items-center gap-2 rounded-lg border border-border/70 bg-muted/20 px-3 py-2 text-xs hover:bg-muted/45"
                      >
                        <input
                          type="checkbox"
                          className="size-4 accent-primary"
                          checked={selectedPermissions.includes(perm.id)}
                          onChange={() => togglePermission(perm.id)}
                          disabled={anyBusy || readOnly}
                        />
                        <span className="font-mono font-medium text-foreground">
                          {key}
                        </span>
                      </label>
                    )
                  })}
                </div>
              )}
            </fieldset>

            <fieldset className="space-y-2.5">
              <legend className="text-sm font-medium text-foreground">
                Cakupan Asrama Role ({selectedDormitories.length} dipilih)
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
                          disabled={anyBusy || readOnly}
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

            {isEdit && !readOnly && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                <label className="flex cursor-pointer items-start gap-2">
                  <input
                    type="checkbox"
                    className="mt-0.5 size-4 accent-primary"
                    checked={confirmRoleRevocation}
                    onChange={(e) => setConfirmRoleRevocation(e.target.checked)}
                    disabled={anyBusy}
                  />
                  <span>
                    Saya memahami perubahan pada role ini akan segera{' '}
                    <strong>
                      mencabut sesi seluruh akun yang menggunakan role ini
                    </strong>
                    .
                  </span>
                </label>
              </div>
            )}
          </CardContent>

          <CardFooter className="flex flex-wrap items-center justify-between gap-3">
            <Button type="submit" disabled={anyBusy || readOnly}>
              {isSaving ? (
                <>
                  <Loader2
                    aria-hidden="true"
                    size={15}
                    className="animate-spin"
                  />
                  Menyimpan Role…
                </>
              ) : (
                <>
                  <Save aria-hidden="true" size={15} />
                  {isEdit ? 'Simpan Perubahan Role' : 'Buat Role Baru'}
                </>
              )}
            </Button>

            {isEdit &&
              canDelete &&
              !isProtectedLegacy &&
              !isOwnRole &&
              !showDeleteConfirm && (
                <Button
                  type="button"
                  size="sm"
                  variant="destructive"
                  disabled={anyBusy}
                  onClick={() => setShowDeleteConfirm(true)}
                >
                  <Trash2 aria-hidden="true" size={14} />
                  Hapus Role
                </Button>
              )}
          </CardFooter>
        </Card>
      </form>

      {isEdit && showDeleteConfirm && !isProtectedLegacy && !isOwnRole && (
        <Alert
          variant="destructive"
          className="border-destructive/40 bg-destructive/5"
        >
          <AlertTriangle aria-hidden="true" />
          <AlertTitle>Konfirmasi Penghapusan Role</AlertTitle>
          <AlertDescription className="space-y-3">
            <p>
              Anda akan menghapus role <strong>{roleDetail?.name}</strong>.
              Penghapusan hanya berhasil jika role ini tidak sedang digunakan
              oleh akun mana pun.
            </p>
            <div className="flex flex-wrap gap-2">
              <Button
                type="button"
                size="sm"
                variant="destructive"
                disabled={anyBusy}
                onClick={() => void handleDelete()}
              >
                {isDeleting ? (
                  <>
                    <Loader2
                      aria-hidden="true"
                      size={14}
                      className="animate-spin"
                    />
                    Menghapus…
                  </>
                ) : (
                  'Ya, Hapus Role Ini'
                )}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={anyBusy}
                onClick={() => setShowDeleteConfirm(false)}
              >
                Batal
              </Button>
            </div>
          </AlertDescription>
        </Alert>
      )}
    </section>
  )
}
