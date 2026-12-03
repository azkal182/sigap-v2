import { z } from 'zod'
import type { AuditOutcome, AuditSource } from '../api/audit'

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const ACTION_PATTERN = /^[a-z._]+$/
const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/

export const AUDIT_OUTCOME_OPTIONS: readonly AuditOutcome[] = [
  'success',
  'denied',
]

export const AUDIT_OUTCOME_LABELS: Record<AuditOutcome, string> = {
  success: 'Berhasil',
  denied: 'Ditolak',
}

export const AUDIT_SOURCE_LABELS: Record<AuditSource, string> = {
  identity: 'Autentikasi',
  student: 'Akses Santri',
  access: 'Administrasi Akses',
  audit: 'Akses Audit',
}

export const AUDIT_PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const

export function isValidCalendarDate(value: string): boolean {
  const match = DATE_PATTERN.exec(value)
  if (!match) {
    return false
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false
  }
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

const optionalUuidField = (label: string) =>
  z.string().refine(
    (val) => {
      const trimmed = val.trim()
      return trimmed.length === 0 || UUID_PATTERN.test(trimmed)
    },
    {
      message: `${label} harus berupa UUID yang valid.`,
    },
  )

const optionalDateField = (label: string) =>
  z.string().refine(
    (val) => {
      const trimmed = val.trim()
      return trimmed.length === 0 || isValidCalendarDate(trimmed)
    },
    {
      message: `${label} harus berformat YYYY-MM-DD yang valid.`,
    },
  )

export const auditFilterFormSchema = z
  .object({
    actorId: optionalUuidField('ID Aktor'),
    targetId: optionalUuidField('ID Target'),
    action: z
      .string()
      .refine((val) => val.trim().length <= 80, {
        message: 'Aksi maksimal 80 karakter.',
      })
      .refine(
        (val) => {
          const trimmed = val.trim()
          return trimmed.length === 0 || ACTION_PATTERN.test(trimmed)
        },
        {
          message:
            'Aksi hanya boleh berisi huruf kecil a–z, titik (.), atau garis bawah (_).',
        },
      ),
    outcome: z.enum(['', 'success', 'denied']),
    from: optionalDateField('Tanggal mulai'),
    to: optionalDateField('Tanggal akhir'),
    limit: z.enum(['10', '25', '50', '100']),
  })
  .refine(
    (data) => {
      const from = data.from.trim()
      const to = data.to.trim()
      if (!from || !to) {
        return true
      }
      return from <= to
    },
    {
      message: 'Tanggal akhir tidak boleh lebih awal dari tanggal mulai.',
      path: ['to'],
    },
  )

export type AuditFilterFormValues = z.infer<typeof auditFilterFormSchema>

const jakartaFormatter = new Intl.DateTimeFormat('id-ID', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: 'short',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

export function formatOccurredAtJakarta(isoUtc: string): string {
  const parsed = new Date(isoUtc)
  if (Number.isNaN(parsed.getTime())) {
    return isoUtc
  }
  return `${jakartaFormatter.format(parsed)} WIB`
}
