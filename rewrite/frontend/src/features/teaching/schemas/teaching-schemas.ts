import { z } from 'zod'
import type { ScheduleTimeBasis } from '../api/teaching'

const textEncoder = new TextEncoder()

export function byteLength(value: string): number {
  return textEncoder.encode(value).byteLength
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const HHMM_REGEX = /^([01]\d|2[0-3]):([0-5]\d)$/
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

export const TEACHER_VIEW_PERMISSIONS = [
  'teacher:view',
  'dormitory.teacher:view',
] as const

export const TEACHER_CREATE_PERMISSIONS = [
  'teacher:add',
  'teacher:create',
  'dormitory.teacher:create',
] as const

export const TEACHER_EDIT_PERMISSIONS = [
  'teacher:edit',
  'teacher:update',
  'dormitory.teacher:edit',
  'dormitory.teacher:update',
] as const

export const SCHEDULE_VIEW_PERMISSIONS = [
  'dormitory.schedule:view',
  'teacher.schedule:view',
] as const

export const SLOT_VIEW_PERMISSIONS = ['dormitory.schedule:view'] as const

export const SCHEDULE_CREATE_PERMISSIONS = ['dormitory.schedule:create'] as const

export const SCHEDULE_EDIT_PERMISSIONS = [
  'dormitory.schedule:edit',
  'dormitory.schedule:update',
] as const

export const SCHEDULE_CLOSE_PERMISSIONS = [
  'dormitory.schedule:edit',
  'dormitory.schedule:update',
  'dormitory.schedule:delete',
] as const

export const DAY_OF_WEEK_OPTIONS = [0, 1, 2, 3, 4, 5, 6] as const

export const DAY_OF_WEEK_LABELS: Record<number, string> = {
  0: 'Ahad',
  1: 'Senin',
  2: 'Selasa',
  3: 'Rabu',
  4: 'Kamis',
  5: 'Jumat',
  6: 'Sabtu',
}

export function formatDayOfWeek(day: number): string {
  return DAY_OF_WEEK_LABELS[day] ?? `Hari ${day}`
}

export type ScheduleDisplayZone = 'WIB' | 'UTC'

export function formatIsoUtcToJakarta(raw: string): string {
  const date = new Date(raw)
  if (Number.isNaN(date.getTime())) {
    return raw
  }
  const formatter = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
  return `${formatter.format(date)} WIB`
}

export interface FormattedScheduleTime {
  display: string
  rawUtc: string | null
  basisLabel: string
  isLegacyUtc: boolean
}

/**
 * Formats V0d schedule timestamps:
 * - LEGACY_UTC: source value treated as UTC with 'Z' suffix; displays either
 *   converted WIB or raw UTC according to user displayZone while preserving rawUtc.
 * - ASIA_JAKARTA: naive local Jakarta wall-clock string without zone shift.
 */
export function formatScheduleTimestamp(
  raw: string | null,
  timeBasis: ScheduleTimeBasis,
  displayZone: ScheduleDisplayZone = 'WIB',
): FormattedScheduleTime {
  if (!raw) {
    return {
      display: 'Berlaku terus',
      rawUtc: null,
      basisLabel:
        timeBasis === 'LEGACY_UTC' ? 'LEGACY_UTC' : 'Asia/Jakarta (WIB)',
      isLegacyUtc: timeBasis === 'LEGACY_UTC',
    }
  }

  if (timeBasis === 'LEGACY_UTC') {
    const normalizedUtc = raw.endsWith('Z') ? raw : `${raw}Z`
    return {
      display:
        displayZone === 'UTC'
          ? normalizedUtc
          : formatIsoUtcToJakarta(normalizedUtc),
      rawUtc: normalizedUtc,
      basisLabel: 'LEGACY_UTC',
      isLegacyUtc: true,
    }
  }

  const match = NAIVE_TIMESTAMP_REGEX.exec(raw.trim())
  if (!match) {
    return {
      display: `${raw} (WIB)`,
      rawUtc: null,
      basisLabel: 'Asia/Jakarta (WIB)',
      isLegacyUtc: false,
    }
  }

  const [, year, monthStr, day, hour, minute] = match
  const monthLabel = ID_MONTHS[Number(monthStr) - 1] ?? monthStr
  const datePart = `${Number(day)} ${monthLabel} ${year}`
  const hasTime = hour !== undefined && minute !== undefined
  return {
    display: hasTime ? `${datePart}, ${hour}:${minute} WIB` : `${datePart} (WIB)`,
    rawUtc: null,
    basisLabel: 'Asia/Jakarta (WIB)',
    isLegacyUtc: false,
  }
}

export function isValidSlotTimeRange(startTime: string, endTime: string): boolean {
  if (!HHMM_REGEX.test(startTime) || !HHMM_REGEX.test(endTime)) {
    return false
  }
  return startTime < endTime
}

function parseIntegerField(raw: string): number {
  const trimmed = raw.trim()
  if (!/^\d+$/.test(trimmed)) {
    return Number.NaN
  }
  return Number.parseInt(trimmed, 10)
}

export interface SearchOnlyFormValues {
  search: string
}

export const teachingSearchFormSchema = z.object({
  search: z.string().refine((val) => byteLength(val.trim()) <= 100, {
    message: 'Kata kunci pencarian maksimal 100 byte.',
  }),
}) satisfies z.ZodType<SearchOnlyFormValues>

export interface CreateTeacherFormValues {
  userId: string
  name: string
  dormitoryIds: string[]
}

export const createTeacherFormSchema = z.object({
  userId: z.string().regex(UUID_REGEX, {
    message: 'Pilih akun pengguna atau masukkan UUID akun yang valid.',
  }),
  name: z
    .string()
    .refine((val) => val.trim().length > 0, {
      message: 'Nama pengajar wajib diisi.',
    })
    .refine((val) => byteLength(val.trim()) <= 255, {
      message: 'Nama pengajar maksimal 255 byte.',
    }),
  dormitoryIds: z
    .array(z.string().regex(UUID_REGEX))
    .min(1, 'Pilih minimal 1 asrama tempat mengajar.')
    .max(100, 'Maksimal 100 asrama.'),
}) satisfies z.ZodType<CreateTeacherFormValues>

export interface UpdateTeacherFormValues {
  name: string
}

export const updateTeacherFormSchema = z.object({
  name: z
    .string()
    .refine((val) => val.trim().length > 0, {
      message: 'Nama pengajar wajib diisi.',
    })
    .refine((val) => byteLength(val.trim()) <= 255, {
      message: 'Nama pengajar maksimal 255 byte.',
    }),
}) satisfies z.ZodType<UpdateTeacherFormValues>

export interface CreateSlotFormValues {
  dormitoryId: string
  slotNumber: string
  startTime: string
  endTime: string
}

export const createSlotFormSchema = z
  .object({
    dormitoryId: z.string().regex(UUID_REGEX, {
      message: 'Pilih asrama untuk slot ini.',
    }),
    slotNumber: z.string().refine(
      (val) => {
        const n = parseIntegerField(val)
        return Number.isInteger(n) && n >= 1 && n <= 999
      },
      { message: 'Nomor slot harus antara 1 sampai 999.' },
    ),
    startTime: z.string().regex(HHMM_REGEX, {
      message: 'Jam mulai harus berformat HH:mm (WIB).',
    }),
    endTime: z.string().regex(HHMM_REGEX, {
      message: 'Jam selesai harus berformat HH:mm (WIB).',
    }),
  })
  .superRefine((values, ctx) => {
    if (
      HHMM_REGEX.test(values.startTime) &&
      HHMM_REGEX.test(values.endTime) &&
      values.startTime >= values.endTime
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['endTime'],
        message: 'Jam selesai harus lebih akhir dari jam mulai dalam satu hari.',
      })
    }
  }) satisfies z.ZodType<CreateSlotFormValues>

export interface UpdateSlotFormValues {
  startTime: string
  endTime: string
}

export const updateSlotFormSchema = z
  .object({
    startTime: z.string().regex(HHMM_REGEX, {
      message: 'Jam mulai harus berformat HH:mm (WIB).',
    }),
    endTime: z.string().regex(HHMM_REGEX, {
      message: 'Jam selesai harus berformat HH:mm (WIB).',
    }),
  })
  .superRefine((values, ctx) => {
    if (
      HHMM_REGEX.test(values.startTime) &&
      HHMM_REGEX.test(values.endTime) &&
      values.startTime >= values.endTime
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['endTime'],
        message: 'Jam selesai harus lebih akhir dari jam mulai dalam satu hari.',
      })
    }
  }) satisfies z.ZodType<UpdateSlotFormValues>

export interface CreateScheduleFormValues {
  dormitoryId: string
  classId: string
  subjectId: string
  teacherId: string
  slotId: string
  dayOfWeek: string
}

export const createScheduleFormSchema = z.object({
  dormitoryId: z.string().regex(UUID_REGEX, {
    message: 'Pilih asrama terlebih dahulu.',
  }),
  classId: z.string().regex(UUID_REGEX, {
    message: 'Pilih kelas aktif.',
  }),
  subjectId: z.string().regex(UUID_REGEX, {
    message: 'Pilih mata pelajaran.',
  }),
  teacherId: z.string().regex(UUID_REGEX, {
    message: 'Pilih pengajar aktif.',
  }),
  slotId: z.string().regex(UUID_REGEX, {
    message: 'Pilih slot waktu.',
  }),
  dayOfWeek: z.string().refine(
    (val) => {
      const n = parseIntegerField(val)
      return Number.isInteger(n) && n >= 0 && n <= 6
    },
    { message: 'Pilih hari (0 = Ahad sampai 6 = Sabtu).' },
  ),
}) satisfies z.ZodType<CreateScheduleFormValues>

export function isUncertainMutationError(
  status: number,
  code: string,
): boolean {
  return (
    status === 0 ||
    status >= 500 ||
    code === 'NETWORK_ERROR' ||
    code === 'DEPENDENCY_TIMEOUT' ||
    code === 'INVALID_RESPONSE'
  )
}
