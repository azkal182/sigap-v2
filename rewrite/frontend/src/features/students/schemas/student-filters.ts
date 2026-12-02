import { z } from 'zod'
import type { components, operations } from '@/lib/api.generated'

export type StudentListQuery = NonNullable<
  operations['listStudents']['parameters']['query']
>
export type StudentStatusFilter = NonNullable<StudentListQuery['status']>
export type StudentGroupScope = components['schemas']['Student']['groupScope']

export const STUDENT_STATUS_OPTIONS = [
  'ACTIVE',
  'INACTIVE',
  'TRANSFERRED',
  'GRADUATED',
] as const satisfies readonly StudentStatusFilter[]

export const STUDENT_STATUS_LABELS: Record<StudentStatusFilter, string> = {
  ACTIVE: 'Aktif',
  INACTIVE: 'Nonaktif',
  TRANSFERRED: 'Pindah',
  GRADUATED: 'Lulus',
}

export const STUDENT_GROUP_LABELS: Record<StudentGroupScope, string> = {
  PUTRA: 'Putra',
  PUTRI: 'Putri',
}

export interface StudentFilterFormValues {
  search: string
  status: '' | StudentStatusFilter
}

const textEncoder = new TextEncoder()

export function byteLength(value: string): number {
  return textEncoder.encode(value).byteLength
}

export const studentFilterFormSchema = z.object({
  search: z.string().refine((val) => byteLength(val.trim()) <= 100, {
    message: 'Kata kunci pencarian maksimal 100 byte.',
  }),
  status: z.enum(['', 'ACTIVE', 'INACTIVE', 'TRANSFERRED', 'GRADUATED']),
}) satisfies z.ZodType<StudentFilterFormValues>
