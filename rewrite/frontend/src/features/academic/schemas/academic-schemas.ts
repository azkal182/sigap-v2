import { z } from 'zod'
import {
  formatStudentHistoryTime,
  getTodayJakartaDate,
  isValidBusinessDate,
  type FormattedHistoryTime,
} from '@/features/students'
import type { AcademicGroupScope, AcademicTimeBasis } from '../api/academic'

const textEncoder = new TextEncoder()

export function byteLength(value: string): number {
  return textEncoder.encode(value).byteLength
}

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const ACADEMIC_GROUP_OPTIONS = [
  'PUTRA',
  'PUTRI',
] as const satisfies readonly AcademicGroupScope[]

export const ACADEMIC_GROUP_LABELS: Record<AcademicGroupScope, string> = {
  PUTRA: 'Putra',
  PUTRI: 'Putri',
}

export type EnrollmentBatchMode = 'transfer' | 'promote' | 'move-dormitory'

export const ENROLLMENT_MODE_LABELS: Record<EnrollmentBatchMode, string> = {
  transfer: 'Pindah Kelas / Asrama + Kelas',
  promote: 'Naik Fan (Dalam Asrama)',
  'move-dormitory': 'Pindah Asrama (Tanpa Kelas)',
}

export const ENROLLMENT_MODE_DESCRIPTIONS: Record<EnrollmentBatchMode, string> =
  {
    transfer:
      'Memindahkan santri aktif ke kelas tujuan dalam fan yang sama, atau pindah ke asrama sekaligus kelas aktif baru. Pindah kelas dalam fan yang sama menutup riwayat kelas sebagai TRANSFERRED; pindah asrama menutup riwayat kelas sebelumnya sebagai GRADUATED.',
    promote:
      'Menaikkan santri aktif ke kelas pada fan berikutnya di asrama yang sama. Riwayat kelas sebelumnya ditutup sebagai GRADUATED.',
    'move-dormitory':
      'Memindahkan santri aktif ke asrama tujuan tanpa menetapkan kelas baru terlebih dahulu. Riwayat kelas sebelumnya ditutup sebagai GRADUATED.',
  }

export function formatAcademicTime(
  raw: string | null,
  basis: AcademicTimeBasis | null,
): FormattedHistoryTime {
  return formatStudentHistoryTime(raw, basis)
}

export { getTodayJakartaDate, isValidBusinessDate }

function parseIntegerField(raw: string): number {
  const trimmed = raw.trim()
  if (!/^-?\d+$/.test(trimmed)) {
    return Number.NaN
  }
  return Number.parseInt(trimmed, 10)
}

export interface SearchFilterFormValues {
  search: string
}

export const academicSearchFormSchema = z.object({
  search: z.string().refine((val) => byteLength(val.trim()) <= 100, {
    message: 'Kata kunci pencarian maksimal 100 byte.',
  }),
}) satisfies z.ZodType<SearchFilterFormValues>

export interface CreateDormitoryFormValues {
  name: string
  groupScope: AcademicGroupScope
  level: string
}

export const createDormitoryFormSchema = z.object({
  name: z
    .string()
    .refine((val) => val.trim().length > 0, {
      message: 'Nama asrama wajib diisi.',
    })
    .refine((val) => byteLength(val.trim()) <= 255, {
      message: 'Nama asrama maksimal 255 byte.',
    }),
  groupScope: z.enum(['PUTRA', 'PUTRI']),
  level: z.string().refine(
    (val) => {
      const n = parseIntegerField(val)
      return Number.isInteger(n) && n >= 1
    },
    { message: 'Level asrama harus bilangan bulat minimal 1.' },
  ),
}) satisfies z.ZodType<CreateDormitoryFormValues>

export interface UpdateDormitoryFormValues {
  name: string
  level: string
}

export const updateDormitoryFormSchema = z.object({
  name: z
    .string()
    .refine((val) => val.trim().length > 0, {
      message: 'Nama asrama wajib diisi.',
    })
    .refine((val) => byteLength(val.trim()) <= 255, {
      message: 'Nama asrama maksimal 255 byte.',
    }),
  level: z.string().refine(
    (val) => {
      const n = parseIntegerField(val)
      return Number.isInteger(n) && n >= 1
    },
    { message: 'Level asrama harus bilangan bulat minimal 1.' },
  ),
}) satisfies z.ZodType<UpdateDormitoryFormValues>

export interface CreateTrackFormValues {
  name: string
  targetDays: string
  level: string
}

export const createTrackFormSchema = z.object({
  name: z
    .string()
    .refine((val) => val.trim().length > 0, {
      message: 'Nama fan wajib diisi.',
    })
    .refine((val) => byteLength(val.trim()) <= 255, {
      message: 'Nama fan maksimal 255 byte.',
    }),
  targetDays: z
    .string()
    .refine(
      (val) => {
        const n = parseIntegerField(val)
        return Number.isInteger(n) && n >= 0
      },
      { message: 'Target hari harus bilangan bulat ≥ 0.' },
    ),
  level: z
    .string()
    .refine(
      (val) => {
        const n = parseIntegerField(val)
        return Number.isInteger(n) && n >= 1
      },
      { message: 'Urutan fan minimal 1.' },
    ),
}) satisfies z.ZodType<CreateTrackFormValues>

export interface UpdateTrackFormValues {
  name: string
  targetDays: string
}

export const updateTrackFormSchema = z.object({
  name: z
    .string()
    .refine((val) => val.trim().length > 0, {
      message: 'Nama fan wajib diisi.',
    })
    .refine((val) => byteLength(val.trim()) <= 255, {
      message: 'Nama fan maksimal 255 byte.',
    }),
  targetDays: z
    .string()
    .refine(
      (val) => {
        const n = parseIntegerField(val)
        return Number.isInteger(n) && n >= 0
      },
      { message: 'Target hari harus bilangan bulat ≥ 0.' },
    ),
}) satisfies z.ZodType<UpdateTrackFormValues>

export interface AttachTrackFormValues {
  trackId: string
  level: string
}

export const attachTrackFormSchema = z.object({
  trackId: z.string().regex(UUID_REGEX, {
    message: 'Pilih fan yang akan dihubungkan.',
  }),
  level: z
    .string()
    .refine(
      (val) => {
        const n = parseIntegerField(val)
        return Number.isInteger(n) && n >= 1
      },
      { message: 'Urutan fan minimal 1.' },
    ),
}) satisfies z.ZodType<AttachTrackFormValues>

export interface ReorderTrackFormValues {
  level: string
}

export const reorderTrackFormSchema = z.object({
  level: z
    .string()
    .refine(
      (val) => {
        const n = parseIntegerField(val)
        return Number.isInteger(n) && n >= 1
      },
      { message: 'Urutan fan minimal 1.' },
    ),
}) satisfies z.ZodType<ReorderTrackFormValues>

export interface CreateClassFormValues {
  name: string
  teacherName: string
  homeroomTeacherId: string
}

export const createClassFormSchema = z.object({
  name: z
    .string()
    .refine((val) => val.trim().length > 0, {
      message: 'Nama kelas wajib diisi.',
    })
    .refine((val) => byteLength(val.trim()) <= 255, {
      message: 'Nama kelas maksimal 255 byte.',
    }),
  teacherName: z
    .string()
    .refine((val) => byteLength(val.trim()) <= 255, {
      message: 'Nama wali kelas maksimal 255 byte.',
    }),
  homeroomTeacherId: z
    .string()
    .refine((val) => val === '' || UUID_REGEX.test(val), {
      message: 'Pilih pengajar yang valid.',
    }),
}) satisfies z.ZodType<CreateClassFormValues>

export interface UpdateClassFormValues {
  name: string
  teacherName: string
  homeroomTeacherId: string
  active: boolean
}

export const updateClassFormSchema = z.object({
  name: z
    .string()
    .refine((val) => val.trim().length > 0, {
      message: 'Nama kelas wajib diisi.',
    })
    .refine((val) => byteLength(val.trim()) <= 255, {
      message: 'Nama kelas maksimal 255 byte.',
    }),
  teacherName: z
    .string()
    .refine((val) => byteLength(val.trim()) <= 255, {
      message: 'Nama wali kelas maksimal 255 byte.',
    }),
  homeroomTeacherId: z
    .string()
    .refine((val) => val === '' || UUID_REGEX.test(val), {
      message: 'Pilih pengajar yang valid.',
    }),
  active: z.boolean(),
}) satisfies z.ZodType<UpdateClassFormValues>

export interface SubjectFormValues {
  name: string
}

export const subjectFormSchema = z.object({
  name: z
    .string()
    .refine((val) => val.trim().length > 0, {
      message: 'Nama mata pelajaran wajib diisi.',
    })
    .refine((val) => byteLength(val.trim()) <= 255, {
      message: 'Nama mata pelajaran maksimal 255 byte.',
    }),
}) satisfies z.ZodType<SubjectFormValues>

export interface CreateSksFormValues {
  name: string
  passingGrade: string
  validFrom: string
  validTo: string
}

export const createSksFormSchema = z
  .object({
    name: z
      .string()
      .refine((val) => Array.from(val.trim()).length >= 3, {
        message: 'Nama SKS minimal 3 karakter.',
      })
      .refine((val) => byteLength(val.trim()) <= 255, {
        message: 'Nama SKS maksimal 255 byte.',
      }),
    passingGrade: z
      .string()
      .refine(
        (val) => {
          const n = parseIntegerField(val)
          return Number.isInteger(n) && n >= 0 && n <= 100
        },
        { message: 'Nilai kelulusan harus bilangan bulat 0–100.' },
      ),
    validFrom: z.string().refine(isValidBusinessDate, {
      message: 'Tanggal mulai berlaku tidak valid (YYYY-MM-DD).',
    }),
    validTo: z.string().refine(
      (val) => val.trim().length === 0 || isValidBusinessDate(val.trim()),
      {
        message: 'Tanggal berakhir tidak valid (YYYY-MM-DD).',
      },
    ),
  })
  .superRefine((values, ctx) => {
    const end = values.validTo.trim()
    if (end.length > 0 && end < values.validFrom) {
      ctx.addIssue({
        code: 'custom',
        path: ['validTo'],
        message: 'Tanggal berakhir tidak boleh lebih awal dari tanggal mulai.',
      })
    }
  }) satisfies z.ZodType<CreateSksFormValues>

export interface CreateSksVersionFormValues {
  name: string
  passingGrade: string
  validFrom: string
}

export const createSksVersionFormSchema = z.object({
  name: z
    .string()
    .refine((val) => Array.from(val.trim()).length >= 3, {
      message: 'Nama versi SKS minimal 3 karakter.',
    })
    .refine((val) => byteLength(val.trim()) <= 255, {
      message: 'Nama versi SKS maksimal 255 byte.',
    }),
  passingGrade: z
    .string()
    .refine(
      (val) => {
        const n = parseIntegerField(val)
        return Number.isInteger(n) && n >= 0 && n <= 100
      },
      { message: 'Nilai kelulusan harus bilangan bulat 0–100.' },
    ),
  validFrom: z.string().refine(isValidBusinessDate, {
    message: 'Tanggal mulai berlaku tidak valid (YYYY-MM-DD).',
  }),
}) satisfies z.ZodType<CreateSksVersionFormValues>

export interface EnrollmentTargetFormValues {
  date: string
  targetDormitoryId: string
  targetClassId: string
}

export function createEnrollmentTargetSchema(mode: EnrollmentBatchMode) {
  return z
    .object({
      date: z.string().refine(isValidBusinessDate, {
        message: 'Tanggal efektif tidak valid (YYYY-MM-DD).',
      }),
      targetDormitoryId: z.string().regex(UUID_REGEX, {
        message: 'Pilih asrama tujuan.',
      }),
      targetClassId: z.string(),
    })
    .superRefine((values, ctx) => {
      if (mode !== 'move-dormitory' && !UUID_REGEX.test(values.targetClassId)) {
        ctx.addIssue({
          code: 'custom',
          path: ['targetClassId'],
          message: 'Pilih kelas aktif tujuan.',
        })
      }
    }) satisfies z.ZodType<EnrollmentTargetFormValues>
}
