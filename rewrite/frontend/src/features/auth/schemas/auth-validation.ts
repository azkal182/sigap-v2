import { z } from 'zod'
import type { components } from '@/lib/api.generated'

export type LoginRequest = components['schemas']['LoginRequest']
export type ChangePasswordRequest =
  components['schemas']['ChangePasswordRequest']

const textEncoder = new TextEncoder()

export function byteLength(value: string): number {
  return textEncoder.encode(value).byteLength
}

export const loginSchema = z.object({
  username: z
    .string()
    .refine((val) => byteLength(val) >= 1, {
      message: 'Username wajib diisi.',
    })
    .refine((val) => byteLength(val) <= 255, {
      message: 'Username maksimal 255 byte.',
    }),
  password: z
    .string()
    .refine((val) => byteLength(val) >= 1, {
      message: 'Password wajib diisi.',
    })
    .refine((val) => byteLength(val) <= 1024, {
      message: 'Password maksimal 1024 byte.',
    }),
}) satisfies z.ZodType<LoginRequest>

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string()
      .refine((val) => byteLength(val) >= 1, {
        message: 'Password saat ini wajib diisi.',
      })
      .refine((val) => byteLength(val) <= 1024, {
        message: 'Password saat ini maksimal 1024 byte.',
      }),
    newPassword: z
      .string()
      .refine((val) => {
        const len = byteLength(val)
        return len >= 8 && len <= 72
      }, {
        message: 'Password baru harus terdiri dari 8 sampai 72 byte.',
      }),
  })
  .refine((data) => data.newPassword !== data.currentPassword, {
    message: 'Password baru harus berbeda dari password lama.',
    path: ['newPassword'],
  }) satisfies z.ZodType<ChangePasswordRequest>
