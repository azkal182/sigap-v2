import { z } from 'zod'
import type { GroupScope, ScopeReviewItem } from '../api/access'

const textEncoder = new TextEncoder()

export function byteLength(value: string): number {
  return textEncoder.encode(value).byteLength
}

export const GROUP_SCOPE_OPTIONS: readonly GroupScope[] = ['PUTRA', 'PUTRI']

export const GROUP_SCOPE_LABELS: Record<GroupScope, string> = {
  PUTRA: 'Putra',
  PUTRI: 'Putri',
}

export const SCOPE_REVIEW_REASON_LABELS: Record<
  ScopeReviewItem['reason'],
  string
> = {
  GROUP_NOT_ASSIGNED: 'Kelompok belum ditetapkan pada akun (hak lama nonaktif)',
}

export const userSearchFormSchema = z.object({
  search: z.string().refine((val) => byteLength(val.trim()) <= 100, {
    message: 'Kata kunci pencarian maksimal 100 byte.',
  }),
})

export type UserSearchFormValues = z.infer<typeof userSearchFormSchema>

const usernameField = z
  .string()
  .refine((val) => val.length > 0, {
    message: 'Username wajib diisi.',
  })
  .refine((val) => val.trim() === val, {
    message: 'Username tidak boleh memiliki spasi di awal atau akhir.',
  })
  .refine((val) => byteLength(val) <= 255, {
    message: 'Username maksimal 255 byte.',
  })

const displayNameField = z
  .string()
  .refine((val) => val.trim().length > 0, {
    message: 'Nama lengkap wajib diisi.',
  })
  .refine((val) => byteLength(val) <= 255, {
    message: 'Nama lengkap maksimal 255 byte.',
  })

const passwordField = z.string().refine(
  (val) => {
    const len = byteLength(val)
    return len >= 8 && len <= 72
  },
  {
    message: 'Password harus terdiri dari 8 sampai 72 byte.',
  },
)

const groupScopeSchema = z.enum(['PUTRA', 'PUTRI'])

export const createUserFormSchema = z
  .object({
    username: usernameField,
    name: displayNameField,
    password: passwordField,
    roleId: z.string().min(1, 'Role wajib dipilih.'),
    groups: z.array(groupScopeSchema).max(2),
    allDormitories: z.boolean(),
    dormitoryIds: z.array(z.string()).max(100),
    enabled: z.boolean(),
  })
  .refine(
    (data) =>
      !data.allDormitories ||
      (data.groups.includes('PUTRA') && data.groups.includes('PUTRI')),
    {
      message:
        'Mode semua asrama mewajibkan kedua kelompok (Putra dan Putri) dipilih.',
      path: ['allDormitories'],
    },
  )

export type CreateUserFormValues = z.infer<typeof createUserFormSchema>

export const updateUserProfileFormSchema = z.object({
  username: usernameField,
  name: displayNameField,
})

export type UpdateUserProfileFormValues = z.infer<
  typeof updateUserProfileFormSchema
>

export const resetUserPasswordFormSchema = z
  .object({
    newPassword: passwordField,
    confirmPassword: z.string().min(1, 'Konfirmasi password wajib diisi.'),
    confirmSessionRevocation: z.boolean().refine((val) => val === true, {
      message:
        'Centang konfirmasi bahwa seluruh sesi akun sasaran akan dicabut.',
    }),
  })
  .refine((data) => data.newPassword === data.confirmPassword, {
    message: 'Konfirmasi password tidak cocok.',
    path: ['confirmPassword'],
  })

export type ResetUserPasswordFormValues = z.infer<
  typeof resetUserPasswordFormSchema
>

export const saveRoleFormSchema = z.object({
  name: z
    .string()
    .refine((val) => val.trim().length > 0, {
      message: 'Nama role wajib diisi.',
    })
    .refine((val) => byteLength(val) <= 255, {
      message: 'Nama role maksimal 255 byte.',
    }),
  permissionIds: z.array(z.string()).max(200),
})

export type SaveRoleFormValues = z.infer<typeof saveRoleFormSchema>

export function formatPermissionKey(resource: string, action: string): string {
  return `${resource}:${action}`
}
