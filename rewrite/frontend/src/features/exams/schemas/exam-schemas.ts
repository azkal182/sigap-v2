import { z } from 'zod'

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const createExamRegistrationFormSchema = z.object({
  studentId: z
    .string()
    .trim()
    .regex(UUID_REGEX, 'Pilih santri aktif terlebih dahulu.'),
  sksVersionId: z
    .string()
    .trim()
    .regex(UUID_REGEX, 'Pilih versi SKS terlebih dahulu.'),
  scheduledLocal: z.string(),
})

export type CreateExamRegistrationFormValues = z.infer<
  typeof createExamRegistrationFormSchema
>

export const gradeExamFormSchema = z.object({
  score: z
    .string()
    .trim()
    .min(1, 'Nilai wajib diisi.')
    .refine((v) => {
      const n = Number(v)
      return Number.isFinite(n) && n >= 0 && n <= 100
    }, 'Nilai harus angka antara 0 sampai 100.'),
  reason: z.string().max(1000, 'Alasan koreksi maksimal 1000 karakter.'),
})

export type GradeExamFormValues = z.infer<typeof gradeExamFormSchema>

export function localInputToJakartaRfc3339(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  if (trimmed.length === 16) return `${trimmed}:00+07:00`
  return `${trimmed}+07:00`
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
