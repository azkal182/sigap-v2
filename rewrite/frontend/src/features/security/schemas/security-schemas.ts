import { z } from 'zod'

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export function formatJakartaDateTime(iso: string | null): string {
  if (!iso) return '—'
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return iso
  return `${new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(date)} WIB`
}

/**
 * Converts a `datetime-local` input string (interpreted as Asia/Jakarta wall-clock)
 * to RFC3339 with explicit `+07:00` offset.
 */
export function localInputToJakartaRfc3339(value: string): string | null {
  const trimmed = value.trim()
  if (!trimmed) return null
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}:00+07:00`
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/.test(trimmed)) {
    return `${trimmed}+07:00`
  }
  return null
}

/**
 * Converts an ISO/UTC timestamp to `YYYY-MM-DDTHH:mm` in Asia/Jakarta for `datetime-local` input.
 */
export function isoToJakartaLocalInput(iso: string | null): string {
  if (!iso) return ''
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return ''
  const parts = new Intl.DateTimeFormat('en-CA', {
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

export interface RecordDepartureFormValues {
  studentId: string
  destination: string
  expectedReturnLocal: string
  note: string
}

export const recordDepartureFormSchema = z.object({
  studentId: z.string().regex(UUID_REGEX, {
    message: 'Pilih santri atau masukkan UUID santri yang valid.',
  }),
  destination: z
    .string()
    .trim()
    .min(1, 'Tujuan keluar / pulang wajib diisi.')
    .max(200, 'Tujuan maksimal 200 karakter.'),
  expectedReturnLocal: z.string(),
  note: z.string().max(500, 'Catatan maksimal 500 karakter.'),
}) satisfies z.ZodType<RecordDepartureFormValues>

export interface ExtendGatePassFormValues {
  expectedReturnLocal: string
  reason: string
}

export const extendGatePassFormSchema = z.object({
  expectedReturnLocal: z.string().min(1, 'Rencana kembali baru wajib diisi.'),
  reason: z.string().max(1000, 'Alasan maksimal 1.000 karakter.'),
}) satisfies z.ZodType<ExtendGatePassFormValues>

export interface CorrectGatePassFormValues {
  departedLocal: string
  expectedReturnLocal: string
  returnedLocal: string
  destination: string
  note: string
  reason: string
}

export const correctGatePassFormSchema = z.object({
  departedLocal: z.string().min(1, 'Waktu keluar wajib diisi.'),
  expectedReturnLocal: z.string(),
  returnedLocal: z.string(),
  destination: z
    .string()
    .trim()
    .min(1, 'Tujuan wajib diisi.')
    .max(200, 'Tujuan maksimal 200 karakter.'),
  note: z.string().max(500, 'Catatan maksimal 500 karakter.'),
  reason: z
    .string()
    .trim()
    .min(1, 'Alasan koreksi wajib diisi.')
    .max(1000, 'Alasan maksimal 1.000 karakter.'),
}) satisfies z.ZodType<CorrectGatePassFormValues>
