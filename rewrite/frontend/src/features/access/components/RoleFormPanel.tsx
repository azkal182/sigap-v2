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
import { useEffect, useRef, useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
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
import { ApiClientError } from '@/lib/api-client'
import {
  createAdminRole,
  deleteAdminRole,
  updateAdminRole,
  type AccessPermission,
  type RoleDetail,
} from '../api/access'
import {
  saveRoleFormSchema,
  type SaveRoleFormValues,
} from '../schemas/access-schemas'
import {
  AccessFeedbackAlert,
  type MutationFeedback,
} from './AccessFeedbackAlert'
import { GroupedPermissionChecklist } from './GroupedPermissionChecklist'

export interface RoleFormPanelProps {
  mode: 'create' | 'edit'
  roleDetail?: RoleDetail
  detailRequestId?: string | null
  currentUserRoleId: string | null
  permissions: AccessPermission[]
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
    },
  })

  const selectedPermissions =
    useWatch({ control, name: 'permissionIds' }) ?? []

  const togglePermission = (permissionId: string) => {
    const next = selectedPermissions.includes(permissionId)
      ? selectedPermissions.filter((id) => id !== permissionId)
      : [...selectedPermissions, permissionId]
    setValue('permissionIds', next, { shouldValidate: true })
  }

  const changeSelectedPermissions = (nextIds: string[]) => {
    setValue('permissionIds', nextIds, { shouldValidate: true })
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
                  Role hanya mengatur kumpulan permission dalam kewenangan Anda.
                  Cakupan kelompok (Putra/Putri) dan asrama ditetapkan pada
                  masing-masing akun.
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

            <GroupedPermissionChecklist
              permissions={permissions}
              selectedIds={selectedPermissions}
              disabled={anyBusy}
              readOnly={readOnly}
              onTogglePermission={togglePermission}
              onChangeSelectedIds={changeSelectedPermissions}
            />

            {isEdit && !readOnly && (
              <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs">
                <div className="flex items-start gap-2">
                  <Checkbox
                    id="role-form-confirm-revocation"
                    className="mt-0.5"
                    checked={confirmRoleRevocation}
                    onCheckedChange={(checked) =>
                      setConfirmRoleRevocation(Boolean(checked))
                    }
                    disabled={anyBusy}
                  />
                  <label
                    htmlFor="role-form-confirm-revocation"
                    className="cursor-pointer"
                  >
                    Saya memahami perubahan pada role ini akan segera{' '}
                    <strong>
                      mencabut sesi seluruh akun yang menggunakan role ini
                    </strong>
                    .
                  </label>
                </div>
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
