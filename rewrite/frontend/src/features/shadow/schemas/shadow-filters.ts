import { z } from 'zod'
import type {
  ShadowComparisonStatus,
  ShadowCoverageState,
  ShadowExecutionStatus,
} from '../api/shadow'

export const SHADOW_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/
const EVENT_TYPE_REGEX = /^[a-z][a-z0-9._]{1,79}$/

export const SHADOW_PAGE_SIZE_OPTIONS = [10, 25, 50, 100] as const

export const SHADOW_EXECUTION_STATUS_LABELS: Record<
  ShadowExecutionStatus,
  string
> = {
  PENDING: 'Menunggu',
  PROCESSING: 'Diproses',
  SUCCEEDED: 'Berhasil Dieksekusi',
  FAILED: 'Gagal',
}

export const SHADOW_COMPARISON_STATUS_LABELS: Record<
  ShadowComparisonStatus,
  string
> = {
  MATCH: 'Cocok',
  MISMATCH: 'Berbeda (Mismatch)',
  UNCOMPARED: 'Belum Dibandingkan',
  INTENTIONAL_DIFF: 'Perbedaan Disepakati',
}

export const SHADOW_COVERAGE_STATE_LABELS: Record<ShadowCoverageState, string> =
  {
    CAPTURED: 'Tertangkap Penuh',
    PARTIAL: 'Sebagian / Pilot',
    NOT_CAPTURED: 'Belum Ditangkap',
  }

function isValidCalendarDate(value: string): boolean {
  const match = DATE_REGEX.exec(value)
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const d = new Date(Date.UTC(year, month - 1, day))
  return (
    d.getUTCFullYear() === year &&
    d.getUTCMonth() === month - 1 &&
    d.getUTCDate() === day
  )
}

export interface ShadowEventsFilterFormValues {
  domain: string
  status: '' | ShadowExecutionStatus
  comparisonStatus: '' | ShadowComparisonStatus
  eventType: string
  from: string
  to: string
  limit: number
}

export const shadowEventsFilterSchema = z
  .object({
    domain: z.string().trim().max(41),
    status: z.enum(['', 'PENDING', 'PROCESSING', 'SUCCEEDED', 'FAILED']),
    comparisonStatus: z.enum([
      '',
      'MATCH',
      'MISMATCH',
      'UNCOMPARED',
      'INTENTIONAL_DIFF',
    ]),
    eventType: z
      .string()
      .trim()
      .refine((v) => v === '' || EVENT_TYPE_REGEX.test(v), {
        message:
          'Jenis event hanya boleh huruf kecil, angka, titik, atau garis bawah (2–80 karakter).',
      }),
    from: z
      .string()
      .trim()
      .refine((v) => v === '' || isValidCalendarDate(v), {
        message: 'Tanggal awal harus valid (YYYY-MM-DD).',
      }),
    to: z
      .string()
      .trim()
      .refine((v) => v === '' || isValidCalendarDate(v), {
        message: 'Tanggal akhir harus valid (YYYY-MM-DD).',
      }),
    limit: z.number().int().min(1).max(100),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, {
    path: ['to'],
    message: 'Tanggal akhir tidak boleh lebih awal dari tanggal awal.',
  }) satisfies z.ZodType<ShadowEventsFilterFormValues>

export function formatShadowTimestampWib(iso: string | null): string {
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
    second: '2-digit',
    hour12: false,
  }).format(date)} WIB`
}

export function formatLagSeconds(seconds: number | null): string {
  if (seconds === null) return 'Tidak ada antrean tertunda'
  if (seconds < 60) return `${seconds} detik`
  const mins = Math.floor(seconds / 60)
  const remSec = seconds % 60
  if (mins < 60) return `${mins} menit ${remSec} detik`
  const hours = Math.floor(mins / 60)
  const remMin = mins % 60
  return `${hours} jam ${remMin} menit`
}
