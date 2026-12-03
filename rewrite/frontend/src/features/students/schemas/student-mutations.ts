import { z } from 'zod'
import type {
  StudentExitType,
  StudentHistoryKind,
  StudentHistoryTimeBasis,
} from '../api/students'
import { byteLength } from './student-filters'

export const EXIT_TYPE_OPTIONS = [
  'GRADUATED',
  'RESIGNED',
  'EXPELLED',
  'TRANSFERRED',
] as const satisfies readonly StudentExitType[]

export const EXIT_TYPE_LABELS: Record<StudentExitType, string> = {
  GRADUATED: 'Lulus',
  RESIGNED: 'Mengundurkan Diri',
  EXPELLED: 'Dikeluarkan',
  TRANSFERRED: 'Pindah',
}

export const HISTORY_KIND_LABELS: Record<StudentHistoryKind, string> = {
  class: 'Riwayat Kelas',
  dormitory: 'Riwayat Asrama',
  lifecycle: 'Perubahan Status',
  legacyExit: 'Catatan Keluar Legacy',
}

export const HISTORY_STATUS_LABELS: Record<string, string> = {
  STUDYING: 'Belajar',
  ACTIVE: 'Aktif',
  GRADUATED: 'Lulus',
  TRANSFERRED: 'Pindah',
  RESIGNED: 'Mengundurkan Diri',
  EXPELLED: 'Dikeluarkan',
  PLACED: 'Penempatan Awal',
  REACTIVATED: 'Reaktivasi',
  LEGACY_EXIT: 'Keluar (Legacy)',
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/
const NAIVE_TIMESTAMP_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?)?$/

const ID_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
] as const

export function isValidBusinessDate(value: string): boolean {
  const match = DATE_REGEX.exec(value)
  if (!match) {
    return false
  }
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false
  }
  const check = new Date(Date.UTC(year, month - 1, day))
  return (
    check.getUTCFullYear() === year &&
    check.getUTCMonth() === month - 1 &&
    check.getUTCDate() === day
  )
}

export function getTodayJakartaDate(): string {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  return formatter.format(new Date())
}

export interface FormattedHistoryTime {
  text: string
  basisLabel: string | null
  isLegacyUnknown: boolean
}

/**
 * Formats naive source timestamps returned by GET /api/v1/students/{id}/history.
 * IMPORTANT: LEGACY_UNKNOWN MUST NEVER be interpreted as UTC or converted across
 * timezones. ASIA_JAKARTA timestamps are already stored as Asia/Jakarta wall-clock
 * strings without offset, so we format wall-clock parts directly without browser TZ shift.
 */
export function formatStudentHistoryTime(
  raw: string | null,
  basis: StudentHistoryTimeBasis | null,
): FormattedHistoryTime {
  if (!raw) {
    return {
      text: 'Tanggal tidak tercatat',
      basisLabel:
        basis === 'LEGACY_UNKNOWN' ? 'Zona Sumber Tidak Diketahui' : null,
      isLegacyUnknown: basis === 'LEGACY_UNKNOWN',
    }
  }

  const match = NAIVE_TIMESTAMP_REGEX.exec(raw.trim())
  if (!match) {
    return {
      text: raw,
      basisLabel:
        basis === 'LEGACY_UNKNOWN'
          ? 'Waktu Sumber (Zona Tidak Diketahui)'
          : basis === 'ASIA_JAKARTA'
            ? 'WIB'
            : null,
      isLegacyUnknown: basis === 'LEGACY_UNKNOWN',
    }
  }

  const [, year, monthStr, day, hour, minute, second] = match
  const monthIdx = Number(monthStr) - 1
  const hasNonZeroTime =
    hour !== undefined &&
    minute !== undefined &&
    !(hour === '00' && minute === '00' && (!second || second === '00'))

  if (basis === 'LEGACY_UNKNOWN') {
    const rawTime = hasNonZeroTime
      ? `${year}-${monthStr}-${day} ${hour}:${minute}${second ? `:${second}` : ''}`
      : `${year}-${monthStr}-${day}`
    return {
      text: rawTime,
      basisLabel: 'Waktu Sumber (Zona Tidak Diketahui)',
      isLegacyUnknown: true,
    }
  }

  const monthLabel = ID_MONTHS[monthIdx] ?? monthStr
  const formattedDate = `${Number(day)} ${monthLabel} ${year}`
  const text = hasNonZeroTime
    ? `${formattedDate}, ${hour}:${minute} WIB`
    : `${formattedDate} (WIB)`

  return {
    text,
    basisLabel: 'Asia/Jakarta (WIB)',
    isLegacyUnknown: false,
  }
}

export interface MemberSearchFormValues {
  search: string
}

export const memberSearchFormSchema = z.object({
  search: z
    .string()
    .refine((val) => Array.from(val.trim()).length >= 2, {
      message: 'Kata kunci pencarian minimal 2 karakter.',
    })
    .refine((val) => byteLength(val.trim()) <= 100, {
      message: 'Kata kunci pencarian maksimal 100 byte.',
    }),
}) satisfies z.ZodType<MemberSearchFormValues>

export interface CreateStudentFormValues {
  memberId: string
  dormitoryId: string
}

export const createStudentFormSchema = z.object({
  memberId: z
    .string()
    .refine((val) => Array.from(val.trim()).length >= 2, {
      message: 'Pilih anggota dari hasil pencarian terlebih dahulu.',
    })
    .refine((val) => byteLength(val.trim()) <= 100, {
      message: 'ID anggota maksimal 100 byte.',
    }),
  dormitoryId: z.string().regex(UUID_REGEX, {
    message: 'Pilih asrama penempatan yang valid.',
  }),
}) satisfies z.ZodType<CreateStudentFormValues>

export interface PlaceStudentFormValues {
  date: string
  dormitoryId: string
  classId: string
  notes: string
}

export const placeStudentFormSchema = z.object({
  date: z.string().refine(isValidBusinessDate, {
    message: 'Masukkan tanggal yang valid (YYYY-MM-DD).',
  }),
  dormitoryId: z.string().regex(UUID_REGEX, {
    message: 'Pilih asrama penempatan.',
  }),
  classId: z.string().regex(UUID_REGEX, {
    message: 'Pilih kelas akademik dalam asrama tersebut.',
  }),
  notes: z.string().refine((val) => byteLength(val.trim()) <= 2000, {
    message: 'Catatan maksimal 2000 byte.',
  }),
}) satisfies z.ZodType<PlaceStudentFormValues>

export interface ExitStudentFormValues {
  exitType: StudentExitType
  exitDate: string
  exitReason: string
  exitNotes: string
}

export const exitStudentFormSchema = z
  .object({
    exitType: z.enum(['GRADUATED', 'RESIGNED', 'EXPELLED', 'TRANSFERRED']),
    exitDate: z.string().refine(isValidBusinessDate, {
      message: 'Masukkan tanggal keluar yang valid (YYYY-MM-DD).',
    }),
    exitReason: z.string().refine((val) => byteLength(val.trim()) <= 500, {
      message: 'Alasan keluar maksimal 500 byte.',
    }),
    exitNotes: z.string().refine((val) => byteLength(val.trim()) <= 2000, {
      message: 'Catatan tambahan maksimal 2000 byte.',
    }),
  })
  .superRefine((values, ctx) => {
    if (values.exitType !== 'GRADUATED' && values.exitReason.trim().length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['exitReason'],
        message: 'Alasan wajib diisi untuk jenis keluar selain Lulus.',
      })
    }
  }) satisfies z.ZodType<ExitStudentFormValues>
