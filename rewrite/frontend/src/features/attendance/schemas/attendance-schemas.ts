import { z } from 'zod'
import type {
  AttendanceMonitorState,
  AttendanceStatus,
  SubmitAttendanceRecordInput,
} from '../api/attendance'

const textEncoder = new TextEncoder()

export function byteLength(value: string): number {
  return textEncoder.encode(value).byteLength
}

const BUSINESS_DATE_REGEX = /^(\d{4})-(\d{2})-(\d{2})$/

export function isValidBusinessDate(value: string): boolean {
  const match = BUSINESS_DATE_REGEX.exec(value.trim())
  if (!match) return false
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  if (month < 1 || month > 12 || day < 1 || day > 31) return false
  const date = new Date(Date.UTC(year, month - 1, day))
  return (
    date.getUTCFullYear() === year &&
    date.getUTCMonth() === month - 1 &&
    date.getUTCDate() === day
  )
}

export function getTodayJakartaDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now)
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026'
  const month = parts.find((p) => p.type === 'month')?.value ?? '01'
  const day = parts.find((p) => p.type === 'day')?.value ?? '01'
  return `${year}-${month}-${day}`
}

export const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export const MAX_ATTENDANCE_ROSTER = 500
export const MAX_ATTENDANCE_NOTE_BYTES = 1000
export const MAX_CORRECTION_REASON_BYTES = 1000

export const ATTENDANCE_STATUS_OPTIONS = [
  'PRESENT',
  'SICK',
  'PERMIT',
  'ABSENT',
] as const satisfies readonly AttendanceStatus[]

export const ATTENDANCE_STATUS_LABELS: Record<AttendanceStatus, string> = {
  PRESENT: 'Hadir',
  SICK: 'Sakit',
  PERMIT: 'Izin',
  ABSENT: 'Tidak Hadir',
}

export const MONITOR_STATE_LABELS: Record<AttendanceMonitorState, string> = {
  OPEN: 'Belum Diisi',
  SAVED: 'Sudah Tersimpan',
  NEEDS_RECONCILIATION: 'Perlu Rekonsiliasi',
}

const JAKARTA_WEEKDAY_MAP: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
}

export function getTodayJakartaDayOfWeek(now: Date = new Date()): number {
  const shortWeekday = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Jakarta',
    weekday: 'short',
  }).format(now)
  return JAKARTA_WEEKDAY_MAP[shortWeekday] ?? 0
}

const JAKARTA_OFFSET_MS = 7 * 60 * 60 * 1000
const SCHEDULE_TIMESTAMP_REGEX =
  /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d+))?)?)?(Z|[+-]\d{2}:?\d{2})?$/

function parseScheduleTimestampMs(
  raw: string,
  timeBasis: 'LEGACY_UTC' | 'ASIA_JAKARTA',
): number | null {
  const trimmed = raw.trim()
  const match = SCHEDULE_TIMESTAMP_REGEX.exec(trimmed)
  if (!match) return null
  const year = Number(match[1])
  const month = Number(match[2])
  const day = Number(match[3])
  const hour = Number(match[4] ?? '0')
  const minute = Number(match[5] ?? '0')
  const second = Number(match[6] ?? '0')
  const fracRaw = match[7] ?? ''
  const ms = fracRaw ? Number(fracRaw.slice(0, 3).padEnd(3, '0')) : 0
  const zone = match[8]

  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const utcWall = Date.UTC(year, month - 1, day, hour, minute, second, ms)
  const verify = new Date(utcWall)
  if (
    verify.getUTCFullYear() !== year ||
    verify.getUTCMonth() !== month - 1 ||
    verify.getUTCDate() !== day
  ) {
    return null
  }

  if (timeBasis === 'LEGACY_UTC') {
    if (zone && zone !== 'Z') {
      const parsed = Date.parse(trimmed)
      return Number.isNaN(parsed) ? null : parsed
    }
    return utcWall
  }

  // ASIA_JAKARTA wall-clock timestamp (UTC+7 without DST)
  return utcWall - JAKARTA_OFFSET_MS
}

export interface ScheduleValidityWindow {
  active: boolean
  validFrom: string
  validTo: string | null
  timeBasis: 'LEGACY_UTC' | 'ASIA_JAKARTA'
  invalidInterval: boolean
}

/**
 * Mirrors backend attendance preview/submit schedule validity rules:
 * - active === true and !invalidInterval
 * - validTo === null || validTo > validFrom
 * - validFrom < (jakartaDate + 1 day at 00:00 WIB)
 * - validTo === null || validTo >= (jakartaDate at 00:00 WIB)
 */
export function isScheduleEffectiveOnJakartaDate(
  schedule: ScheduleValidityWindow,
  jakartaDate: string,
): boolean {
  if (!schedule.active || schedule.invalidInterval) return false
  if (!isValidBusinessDate(jakartaDate)) return false
  const [year, month, day] = jakartaDate.split('-').map(Number)
  if (!year || !month || !day) return false

  const validFromMs = parseScheduleTimestampMs(
    schedule.validFrom,
    schedule.timeBasis,
  )
  if (validFromMs === null) return false

  let validToMs: number | null = null
  if (schedule.validTo !== null) {
    validToMs = parseScheduleTimestampMs(schedule.validTo, schedule.timeBasis)
    if (validToMs === null || validToMs <= validFromMs) return false
  }

  const dayStartMs = Date.UTC(year, month - 1, day) - JAKARTA_OFFSET_MS
  const nextDayStartMs = dayStartMs + 24 * 60 * 60 * 1000

  return (
    validFromMs < nextDayStartMs &&
    (validToMs === null || validToMs >= dayStartMs)
  )
}

export function formatJakartaDateLong(dateStr: string): string {
  if (!isValidBusinessDate(dateStr)) return dateStr
  const [y, m, d] = dateStr.split('-').map(Number)
  if (!y || !m || !d) return dateStr
  const utcDate = new Date(Date.UTC(y, m - 1, d, 5, 0, 0))
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta',
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  }).format(utcDate)
}

export function generateUuidV4(): string {
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.randomUUID === 'function'
  ) {
    return crypto.randomUUID()
  }
  const bytes = new Uint8Array(16)
  if (
    typeof crypto !== 'undefined' &&
    typeof crypto.getRandomValues === 'function'
  ) {
    crypto.getRandomValues(bytes)
  } else {
    for (let i = 0; i < 16; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256)
    }
  }
  bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40
  bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

/**
 * Produces a deterministic fingerprint of an attendance submission payload so
 * an idempotencyKey is reused ONLY when retrying an identical payload.
 */
export function computeAttendancePayloadFingerprint(
  scheduleId: string,
  date: string,
  records: readonly SubmitAttendanceRecordInput[],
): string {
  const normalized = [...records]
    .map((r) => ({
      studentId: r.studentId,
      status: r.status,
      note: r.note && r.note.trim().length > 0 ? r.note.trim() : null,
    }))
    .sort((a, b) => a.studentId.localeCompare(b.studentId))
  return JSON.stringify({ scheduleId, date, records: normalized })
}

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

export interface CorrectionFilterFormValues {
  classId: string
  date: string
}

export const correctionFilterFormSchema = z.object({
  classId: z.string().regex(UUID_REGEX, {
    message: 'Pilih kelas atau masukkan UUID kelas yang valid.',
  }),
  date: z.string().refine(isValidBusinessDate, {
    message: 'Tanggal tidak valid (gunakan format YYYY-MM-DD).',
  }),
}) satisfies z.ZodType<CorrectionFilterFormValues>

export interface CorrectRecordFormValues {
  status: AttendanceStatus
  reason: string
}

export const correctRecordFormSchema = z.object({
  status: z.enum(['PRESENT', 'SICK', 'PERMIT', 'ABSENT']),
  reason: z
    .string()
    .refine((val) => val.trim().length > 0, {
      message: 'Alasan koreksi wajib diisi.',
    })
    .refine((val) => byteLength(val.trim()) <= MAX_CORRECTION_REASON_BYTES, {
      message: 'Alasan koreksi maksimal 1.000 byte.',
    }),
}) satisfies z.ZodType<CorrectRecordFormValues>
