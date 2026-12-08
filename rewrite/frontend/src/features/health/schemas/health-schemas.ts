import { z } from 'zod'

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const createHealthVisitFormSchema = z.object({
  studentId: z
    .string()
    .trim()
    .regex(UUID_REGEX, 'Masukkan UUID santri yang valid.'),
  complaint: z
    .string()
    .trim()
    .min(1, 'Keluhan wajib diisi.')
    .max(1000, 'Keluhan maksimal 1000 karakter.'),
  isInpatient: z.boolean(),
  careNote: z.string().max(1000, 'Catatan perawatan maksimal 1000 karakter.'),
})

export type CreateHealthVisitFormValues = z.infer<
  typeof createHealthVisitFormSchema
>

export const correctHealthVisitFormSchema = z.object({
  arrivedLocal: z.string().min(1, 'Waktu masuk UKS wajib diisi.'),
  returnedLocal: z.string(),
  isInpatient: z.boolean(),
  complaint: z
    .string()
    .trim()
    .min(1, 'Keluhan wajib diisi.')
    .max(1000, 'Keluhan maksimal 1000 karakter.'),
  careNote: z.string().max(1000, 'Catatan perawatan maksimal 1000 karakter.'),
  reason: z
    .string()
    .trim()
    .min(1, 'Alasan koreksi wajib diisi.')
    .max(1000, 'Alasan koreksi maksimal 1000 karakter.'),
})

export type CorrectHealthVisitFormValues = z.infer<
  typeof correctHealthVisitFormSchema
>

export function localInputToJakartaRfc3339(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.length === 16) return `${trimmed}:00+07:00`
  return `${trimmed}+07:00`
}

export function isoToJakartaLocalInput(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(date)
  const get = (t: string) => parts.find((p) => p.type === t)?.value ?? ''
  return `${get('year')}-${get('month')}-${get('day')}T${get('hour')}:${get('minute')}`
}

export function formatJakartaDateTime(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date)} WIB`
}
