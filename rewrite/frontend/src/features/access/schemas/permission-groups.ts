import type { AccessPermission } from '../api/access'
import { formatPermissionKey } from './access-schemas'

export type OverrideChoice = 'inherit' | 'allow' | 'deny'

export interface PermissionResourceGroup {
  resource: string
  label: string
  permissions: AccessPermission[]
}

const RESOURCE_LABELS: Record<string, string> = {
  academic: 'Akademik',
  attendance: 'Absensi',
  audit: 'Audit Aktivitas',
  class: 'Kelas Akademik',
  dauroh: 'Dauroh',
  dormitory: 'Asrama',
  'dormitory.report': 'Laporan Asrama & Rapor',
  exam: 'Ujian & SKS',
  fan: 'Fan / Kurikulum',
  gate: 'Keamanan Keluar–Kembali',
  leadership: 'Kepengurusan',
  permission: 'Hak Akses',
  report: 'Laporan Akademik',
  'report-attend': 'Laporan Kehadiran',
  role: 'Manajemen Role',
  schedule: 'Jadwal Pelajaran',
  security: 'Keamanan Pondok',
  sks: 'Progres SKS',
  student: 'Data Santri',
  subject: 'Mata Pelajaran',
  survey: 'Survei',
  teacher: 'Pengajar',
  track: 'Fan / Kurikulum',
  uks: 'Unit Kesehatan (UKS)',
  user: 'Manajemen Akun',
}

const ACTION_ORDER: Record<string, number> = {
  view: 0,
  list: 1,
  add: 2,
  create: 3,
  edit: 4,
  update: 5,
  delete: 6,
  export: 7,
}

export function getResourceLabel(resource: string): string {
  const normalized = resource.trim().toLowerCase()
  const known = RESOURCE_LABELS[normalized]
  if (known) {
    return known
  }
  return normalized
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
}

function compareActions(a: string, b: string): number {
  const rankA = ACTION_ORDER[a.toLowerCase()] ?? 99
  const rankB = ACTION_ORDER[b.toLowerCase()] ?? 99
  if (rankA !== rankB) {
    return rankA - rankB
  }
  return a.localeCompare(b)
}

export function groupPermissionsByResource(
  permissions: AccessPermission[],
  keyword = '',
): PermissionResourceGroup[] {
  const trimmed = keyword.trim().toLowerCase()
  const byResource = new Map<string, AccessPermission[]>()

  for (const perm of permissions) {
    const key = formatPermissionKey(perm.resource, perm.action).toLowerCase()
    const label = getResourceLabel(perm.resource).toLowerCase()
    if (
      trimmed.length > 0 &&
      !key.includes(trimmed) &&
      !label.includes(trimmed)
    ) {
      continue
    }
    const existing = byResource.get(perm.resource)
    if (existing) {
      existing.push(perm)
    } else {
      byResource.set(perm.resource, [perm])
    }
  }

  return Array.from(byResource.entries())
    .sort(([resA], [resB]) => resA.localeCompare(resB))
    .map(([resource, items]) => ({
      resource,
      label: getResourceLabel(resource),
      permissions: [...items].sort((a, b) =>
        compareActions(a.action, b.action),
      ),
    }))
}
