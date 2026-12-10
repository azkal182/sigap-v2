const APP_NAME = 'SIGAP Akademik'

interface RouteTitleRule {
  match: (pathname: string) => boolean
  title: string
}

const ROUTE_TITLE_RULES: RouteTitleRule[] = [
  { match: (p) => p === '/login', title: 'Masuk' },
  { match: (p) => p.startsWith('/surveys/'), title: 'Survei Publik' },
  { match: (p) => p === '/', title: 'Beranda' },
  { match: (p) => p === '/attendance', title: 'Isi Absensi' },
  { match: (p) => p.startsWith('/attendance/take/'), title: 'Pengisian Absensi' },
  { match: (p) => p === '/attendance/monitor', title: 'Monitoring Absensi' },
  { match: (p) => p === '/attendance/corrections', title: 'Koreksi Absensi' },
  { match: (p) => p === '/attendance/teachers', title: 'Kehadiran Pengajar' },
  {
    match: (p) => p.startsWith('/security/gate-passes'),
    title: 'Keamanan Keluar–Kembali',
  },
  { match: (p) => p.startsWith('/health/visits'), title: 'Kunjungan UKS' },
  { match: (p) => p === '/students', title: 'Data & Riwayat Santri' },
  { match: (p) => p === '/students/new', title: 'Tambah Santri' },
  { match: (p) => p.startsWith('/students/'), title: 'Detail Santri' },
  {
    match: (p) => p === '/academic/dormitories',
    title: 'Asrama, Fan & Kelas',
  },
  {
    match: (p) => p.startsWith('/academic/dormitories/'),
    title: 'Detail Asrama',
  },
  {
    match: (p) => p === '/academic/enrollments',
    title: 'Perpindahan & Kenaikan',
  },
  {
    match: (p) => p === '/academic/sks-reconciliation',
    title: 'Rekonsiliasi SKS',
  },
  { match: (p) => p === '/teaching/teachers', title: 'Pengajar' },
  {
    match: (p) => p.startsWith('/teaching/teachers/'),
    title: 'Detail Pengajar',
  },
  { match: (p) => p === '/teaching/schedules', title: 'Jadwal Pelajaran' },
  {
    match: (p) => p === '/teaching/schedules/reconciliation',
    title: 'Rekonsiliasi Jadwal',
  },
  { match: (p) => p === '/teaching/slots', title: 'Slot Waktu' },
  { match: (p) => p === '/exams', title: 'Ujian & Progres SKS' },
  { match: (p) => p === '/reports', title: 'Laporan Akademik' },
  { match: (p) => p === '/leadership', title: 'Kepengurusan' },
  { match: (p) => p === '/admin/surveys', title: 'Survei & Periode' },
  {
    match: (p) => p === '/admin/integrations',
    title: 'Integrasi & Distribusi',
  },
  { match: (p) => p === '/admin/users', title: 'Pengguna' },
  { match: (p) => p === '/admin/users/new', title: 'Tambah Pengguna' },
  { match: (p) => p.startsWith('/admin/users/'), title: 'Detail Pengguna' },
  { match: (p) => p === '/admin/roles', title: 'Peran & Hak Akses' },
  { match: (p) => p === '/admin/roles/new', title: 'Tambah Peran' },
  { match: (p) => p.startsWith('/admin/roles/'), title: 'Detail Peran' },
  { match: (p) => p === '/admin/audit-events', title: 'Audit Aktivitas' },
  {
    match: (p) => p.startsWith('/admin/audit-events/'),
    title: 'Detail Audit Aktivitas',
  },
  { match: (p) => p === '/admin/shadow', title: 'Monitoring Shadow' },
  {
    match: (p) => p.startsWith('/admin/shadow/events/'),
    title: 'Detail Event Shadow',
  },
  { match: (p) => p === '/account/security', title: 'Keamanan & Password' },
]

export function resolveDocumentTitle(pathname: string): string {
  const matched = ROUTE_TITLE_RULES.find((rule) => rule.match(pathname))
  return matched ? `${matched.title} — ${APP_NAME}` : APP_NAME
}
