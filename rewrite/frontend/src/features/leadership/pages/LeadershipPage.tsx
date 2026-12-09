import { useEffect, useState } from 'react'
import { Crown, Plus, Trash2, Users } from 'lucide-react'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/shared'
import { useMyAccess } from '@/features/access'
import { ApiClientError } from '@/lib/api-client'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import {
  createLeadershipAssignment,
  createLeadershipGroup,
  createLeadershipTerm,
  deleteLeadershipAssignment,
  listLeadershipAssignments,
  listLeadershipGroups,
  listLeadershipTerms,
  searchActiveStudents,
  type LeadershipAssignment,
  type LeadershipGroup,
  type LeadershipRole,
  type LeadershipTerm,
  type StudentSearchOption,
} from '../api/leadership'

type ActiveTab = 'assignments' | 'groups' | 'terms'

function errorMessage(err: unknown): string {
  if (err instanceof ApiClientError) return err.message
  return 'Gagal memuat atau menyimpan data kepengurusan.'
}

export function LeadershipPage() {
  const access = useMyAccess()

  const canCreateGroup =
    access.status === 'ready' &&
    access.hasPermission('leadership.list', 'create')
  const canDeleteAssignment =
    access.status === 'ready' &&
    access.hasPermission('leadership.list', 'delete')
  const canCreateTerm =
    access.status === 'ready' &&
    access.hasPermission('leadership.term', 'create')

  const [tab, setTab] = useState<ActiveTab>('assignments')
  const [groups, setGroups] = useState<LeadershipGroup[]>([])
  const [terms, setTerms] = useState<LeadershipTerm[]>([])
  const [assignments, setAssignments] = useState<LeadershipAssignment[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  // Filters
  const [filterTermId, setFilterTermId] = useState<string>('ALL')
  const [filterGroupId, setFilterGroupId] = useState<string>('ALL')
  const [filterRole, setFilterRole] = useState<string>('ALL')
  const [search, setSearch] = useState('')
  const [debouncedSearch, setDebouncedSearch] = useState('')
  const [confirmDeleteTarget, setConfirmDeleteTarget] =
    useState<LeadershipAssignment | null>(null)
  const [deleting, setDeleting] = useState(false)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(search)
    }, 250)
    return () => window.clearTimeout(timer)
  }, [search])

  // New group form
  const [groupName, setGroupName] = useState('')
  const [groupDescription, setGroupDescription] = useState('')

  // New term form
  const [termName, setTermName] = useState('')
  const [termStartDate, setTermStartDate] = useState('')
  const [termEndDate, setTermEndDate] = useState('')

  // New assignment form
  const [assignGroupId, setAssignGroupId] = useState('')
  const [assignTermId, setAssignTermId] = useState('')
  const [assignRole, setAssignRole] = useState<LeadershipRole>('MEMBER')
  const [assignNotes, setAssignNotes] = useState('')
  const [studentQuery, setStudentQuery] = useState('')
  const [studentOptions, setStudentOptions] = useState<StudentSearchOption[]>(
    [],
  )
  const [selectedStudentId, setSelectedStudentId] = useState('')

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const [gData, tData, aData] = await Promise.all([
          listLeadershipGroups(controller.signal),
          listLeadershipTerms(controller.signal),
          listLeadershipAssignments(
            {
              termId: filterTermId === 'ALL' ? undefined : filterTermId,
              groupId: filterGroupId === 'ALL' ? undefined : filterGroupId,
              role:
                filterRole === 'ALL'
                  ? undefined
                  : (filterRole as LeadershipRole),
              search: debouncedSearch.trim() || undefined,
              page: 1,
              limit: 50,
            },
            controller.signal,
          ),
        ])
        if (controller.signal.aborted) return
        setError(null)
        setGroups(gData)
        setTerms(tData)
        setAssignments(aData)
        setAssignGroupId((prev) => prev || gData[0]?.id || '')
        setAssignTermId(
          (prev) =>
            prev ||
            tData.find((t) => t.isCurrent)?.id ||
            tData[0]?.id ||
            '',
        )
      } catch (err) {
        if (controller.signal.aborted) return
        setError(errorMessage(err))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => {
      controller.abort()
    }
  }, [reloadTick, filterTermId, filterGroupId, filterRole, debouncedSearch])

  async function handleSearchStudents() {
    try {
      const opts = await searchActiveStudents(studentQuery)
      setStudentOptions(opts)
      if (opts[0]) setSelectedStudentId(opts[0].id)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function handleCreateGroup() {
    setError(null)
    setNotice(null)
    try {
      const created = await createLeadershipGroup({
        name: groupName.trim(),
        description: groupDescription.trim() || null,
      })
      setGroupName('')
      setGroupDescription('')
      setNotice(`Bidang kepengurusan "${created.name}" berhasil ditambahkan.`)
      setReloadTick((t) => t + 1)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function handleCreateTerm() {
    setError(null)
    setNotice(null)
    try {
      const created = await createLeadershipTerm({
        name: termName.trim(),
        startDate: termStartDate,
        endDate: termEndDate,
      })
      setTermName('')
      setTermStartDate('')
      setTermEndDate('')
      setNotice(`Periode kepengurusan "${created.name}" berhasil ditambahkan.`)
      setReloadTick((t) => t + 1)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function handleCreateAssignment() {
    if (!assignGroupId || !assignTermId || !selectedStudentId) {
      setError('Pilih bidang kepengurusan, periode, dan santri terlebih dahulu.')
      return
    }
    setError(null)
    setNotice(null)
    try {
      const created = await createLeadershipAssignment({
        groupId: assignGroupId,
        termId: assignTermId,
        studentId: selectedStudentId,
        role: assignRole,
        notes: assignNotes.trim() || null,
      })
      setAssignNotes('')
      setNotice(
        `${created.studentName} berhasil ditetapkan sebagai ${created.role === 'CHAIRMAN' ? 'Ketua' : 'Anggota'} ${created.groupName} (${created.termName}).`,
      )
      setReloadTick((t) => t + 1)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  async function handleDeleteAssignment(id: string) {
    setError(null)
    setNotice(null)
    try {
      await deleteLeadershipAssignment(id)
      setNotice('Penugasan pengurus berhasil dihapus.')
      setReloadTick((t) => t + 1)
    } catch (err) {
      setError(errorMessage(err))
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">
          Kepengurusan Santri
        </h1>
        <p className="text-sm text-muted-foreground">
          Kelola bidang kepengurusan, periode terpisah (YYYY-YYYY), serta
          penugasan ketua &amp; anggota dalam cakupan asrama Anda.
        </p>
      </div>

      {error && (
        <Alert variant="destructive">
          <AlertTitle>Terjadi Kendala</AlertTitle>
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}
      {notice && (
        <Alert>
          <AlertTitle>Berhasil</AlertTitle>
          <AlertDescription>{notice}</AlertDescription>
        </Alert>
      )}

      <div role="tablist" className="flex flex-wrap gap-2">
        <Button
          type="button"
          role="tab"
          aria-selected={tab === 'assignments'}
          variant={tab === 'assignments' ? 'default' : 'outline'}
          onClick={() => setTab('assignments')}
        >
          <Users className="mr-2 size-4" />
          Daftar Pengurus
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={tab === 'groups'}
          variant={tab === 'groups' ? 'default' : 'outline'}
          onClick={() => setTab('groups')}
        >
          <Crown className="mr-2 size-4" />
          Bidang Kepengurusan ({groups.length})
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={tab === 'terms'}
          variant={tab === 'terms' ? 'default' : 'outline'}
          onClick={() => setTab('terms')}
        >
          Periode Kepengurusan ({terms.length})
        </Button>
      </div>

      {tab === 'assignments' && (
        <div className="space-y-4">
          {canCreateGroup && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Tunjuk Ketua atau Anggota Pengurus
                </CardTitle>
                <CardDescription>
                  Aturan sistem: maksimal 1 jabatan per santri dalam satu
                  periode dan maksimal 1 Ketua per bidang dalam satu periode.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label>Bidang Kepengurusan</Label>
                  <Select
                    value={assignGroupId}
                    onValueChange={(v) => setAssignGroupId(v ?? '')}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Pilih bidang" />
                    </SelectTrigger>
                    <SelectContent>
                      {groups.map((g) => (
                        <SelectItem key={g.id} value={g.id}>
                          {g.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Periode Kepengurusan</Label>
                  <Select
                    value={assignTermId}
                    onValueChange={(v) => setAssignTermId(v ?? '')}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Pilih periode" />
                    </SelectTrigger>
                    <SelectContent>
                      {terms.map((t) => (
                        <SelectItem key={t.id} value={t.id}>
                          {t.name} {t.isCurrent ? '(Berlaku)' : ''}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="leadership-student-search">
                    Cari Santri Aktif (Nama / NIS)
                  </Label>
                  <div className="flex gap-2">
                    <Input
                      id="leadership-student-search"
                      value={studentQuery}
                      onChange={(e) => setStudentQuery(e.target.value)}
                      placeholder="Ketik nama atau NIS santri"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => void handleSearchStudents()}
                    >
                      Cari Santri
                    </Button>
                  </div>
                </div>
                <div className="space-y-2">
                  <Label>Pilih Santri</Label>
                  <Select
                    value={selectedStudentId}
                    onValueChange={(v) => setSelectedStudentId(v ?? '')}
                  >
                    <SelectTrigger>
                      <SelectValue placeholder="Hasil pencarian santri" />
                    </SelectTrigger>
                    <SelectContent>
                      {studentOptions.map((s) => (
                        <SelectItem key={s.id} value={s.id}>
                          {s.name} ({s.nis})
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label>Jabatan</Label>
                  <Select
                    value={assignRole}
                    onValueChange={(v) =>
                      setAssignRole((v as LeadershipRole) ?? 'MEMBER')
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="CHAIRMAN">Ketua (CHAIRMAN)</SelectItem>
                      <SelectItem value="MEMBER">Anggota (MEMBER)</SelectItem>
                    </SelectContent>
                  </Select>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="leadership-assign-notes">
                    Catatan (Opsional)
                  </Label>
                  <Input
                    id="leadership-assign-notes"
                    value={assignNotes}
                    onChange={(e) => setAssignNotes(e.target.value)}
                    placeholder="Keterangan tambahan"
                  />
                </div>
                <div className="md:col-span-2">
                  <Button
                    type="button"
                    onClick={() => void handleCreateAssignment()}
                  >
                    <Plus className="mr-2 size-4" />
                    Simpan Penugasan Pengurus
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardHeader>
              <CardTitle className="text-base">
                Daftar Pengurus Terdaftar
              </CardTitle>
              <CardDescription>
                Menampilkan pengurus dalam cakupan kelompok &amp; asrama Anda.
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              <div className="grid gap-3 md:grid-cols-4">
                <Select
                  value={filterTermId}
                  onValueChange={(v) => setFilterTermId(v ?? 'ALL')}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Semua Periode" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Semua Periode</SelectItem>
                    {terms.map((t) => (
                      <SelectItem key={t.id} value={t.id}>
                        {t.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={filterGroupId}
                  onValueChange={(v) => setFilterGroupId(v ?? 'ALL')}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Semua Bidang" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Semua Bidang</SelectItem>
                    {groups.map((g) => (
                      <SelectItem key={g.id} value={g.id}>
                        {g.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <Select
                  value={filterRole}
                  onValueChange={(v) => setFilterRole(v ?? 'ALL')}
                >
                  <SelectTrigger>
                    <SelectValue placeholder="Semua Jabatan" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="ALL">Semua Jabatan</SelectItem>
                    <SelectItem value="CHAIRMAN">Ketua</SelectItem>
                    <SelectItem value="MEMBER">Anggota</SelectItem>
                  </SelectContent>
                </Select>
                <Input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Cari nama/NIS santri..."
                />
              </div>

              {loading ? (
                <p className="text-sm text-muted-foreground">
                  Memuat daftar pengurus...
                </p>
              ) : assignments.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Belum ada pengurus yang cocok dengan filter.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Periode</TableHead>
                      <TableHead>Bidang</TableHead>
                      <TableHead>Santri</TableHead>
                      <TableHead>Asrama</TableHead>
                      <TableHead>Jabatan</TableHead>
                      <TableHead>Sumber</TableHead>
                      {canDeleteAssignment && <TableHead>Aksi</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {assignments.map((a) => (
                      <TableRow key={a.id}>
                        <TableCell className="font-medium">
                          {a.termName}
                        </TableCell>
                        <TableCell>{a.groupName}</TableCell>
                        <TableCell>
                          <div className="font-medium">{a.studentName}</div>
                          <div className="text-xs text-muted-foreground">
                            NIS {a.studentNis}
                          </div>
                        </TableCell>
                        <TableCell>{a.dormitoryName ?? '-'}</TableCell>
                        <TableCell>
                          <Badge
                            variant={
                              a.role === 'CHAIRMAN' ? 'default' : 'secondary'
                            }
                          >
                            {a.role === 'CHAIRMAN' ? 'Ketua' : 'Anggota'}
                          </Badge>
                        </TableCell>
                        <TableCell>
                          <Badge variant="outline">
                            {a.source === 'LEGACY'
                              ? 'Migrasi Legacy'
                              : 'Operasional'}
                          </Badge>
                        </TableCell>
                        {canDeleteAssignment && (
                          <TableCell>
                            <Button
                              type="button"
                              size="sm"
                              variant="ghost"
                              aria-label={`Hapus penugasan ${a.studentName}`}
                              title="Hapus penugasan"
                              disabled={deleting}
                              onClick={() => setConfirmDeleteTarget(a)}
                            >
                              <Trash2 aria-hidden="true" className="size-4" />
                            </Button>
                          </TableCell>
                        )}
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'groups' && (
        <div className="space-y-4">
          {canCreateGroup && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Tambah Bidang Kepengurusan
                </CardTitle>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="leadership-group-name">Nama Bidang</Label>
                  <Input
                    id="leadership-group-name"
                    value={groupName}
                    onChange={(e) => setGroupName(e.target.value)}
                    placeholder="Contoh: Keamanan Putra"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="leadership-group-desc">
                    Deskripsi (Opsional)
                  </Label>
                  <Input
                    id="leadership-group-desc"
                    value={groupDescription}
                    onChange={(e) => setGroupDescription(e.target.value)}
                    placeholder="Tugas pokok bidang"
                  />
                </div>
                <div className="md:col-span-2">
                  <Button
                    type="button"
                    onClick={() => void handleCreateGroup()}
                    disabled={!groupName.trim()}
                  >
                    <Plus className="mr-2 size-4" />
                    Tambah Bidang
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="pt-6">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Nama Bidang</TableHead>
                    <TableHead>Deskripsi</TableHead>
                    <TableHead>Total Pengurus (Cakupan)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {groups.map((g) => (
                    <TableRow key={g.id}>
                      <TableCell className="font-medium">{g.name}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">
                        {g.description ?? '-'}
                      </TableCell>
                      <TableCell>{g.assignmentCount}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      {tab === 'terms' && (
        <div className="space-y-4">
          {canCreateTerm && (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">
                  Tambah Periode Kepengurusan
                </CardTitle>
                <CardDescription>
                  Format nama periode wajib YYYY-YYYY dan terpisah dari periode
                  survei.
                </CardDescription>
              </CardHeader>
              <CardContent className="grid gap-4 md:grid-cols-3">
                <div className="space-y-2">
                  <Label htmlFor="leadership-term-name">Nama Periode</Label>
                  <Input
                    id="leadership-term-name"
                    value={termName}
                    onChange={(e) => setTermName(e.target.value)}
                    placeholder="2025-2026"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="leadership-term-start">Tanggal Mulai</Label>
                  <Input
                    id="leadership-term-start"
                    type="date"
                    value={termStartDate}
                    onChange={(e) => setTermStartDate(e.target.value)}
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="leadership-term-end">Tanggal Selesai</Label>
                  <Input
                    id="leadership-term-end"
                    type="date"
                    value={termEndDate}
                    onChange={(e) => setTermEndDate(e.target.value)}
                  />
                </div>
                <div className="md:col-span-3">
                  <Button
                    type="button"
                    onClick={() => void handleCreateTerm()}
                    disabled={!termName.trim() || !termStartDate || !termEndDate}
                  >
                    <Plus className="mr-2 size-4" />
                    Tambah Periode
                  </Button>
                </div>
              </CardContent>
            </Card>
          )}

          <Card>
            <CardContent className="pt-6">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Periode</TableHead>
                    <TableHead>Rentang Tanggal</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Total Pengurus (Cakupan)</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {terms.map((t) => (
                    <TableRow key={t.id}>
                      <TableCell className="font-medium">{t.name}</TableCell>
                      <TableCell>
                        {t.startDate} s.d. {t.endDate}
                      </TableCell>
                      <TableCell>
                        {t.isCurrent ? (
                          <Badge>Berlaku</Badge>
                        ) : (
                          <Badge variant="secondary">Arsip</Badge>
                        )}
                      </TableCell>
                      <TableCell>{t.assignmentCount}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmDeleteTarget)}
        onOpenChange={(open) => {
          if (!open && !deleting) setConfirmDeleteTarget(null)
        }}
        title="Hapus Penugasan Pengurus?"
        description={
          confirmDeleteTarget
            ? `Hapus ${confirmDeleteTarget.studentName} dari jabatan ${confirmDeleteTarget.role === 'CHAIRMAN' ? 'Ketua' : 'Anggota'} pada bidang ${confirmDeleteTarget.groupName} (${confirmDeleteTarget.termName})?`
            : ''
        }
        confirmLabel="Ya, Hapus"
        variant="destructive"
        isPending={deleting}
        onConfirm={async () => {
          if (!confirmDeleteTarget) return
          setDeleting(true)
          try {
            await handleDeleteAssignment(confirmDeleteTarget.id)
            toast.success('Penugasan dihapus', {
              description: confirmDeleteTarget.studentName,
            })
            setConfirmDeleteTarget(null)
          } finally {
            setDeleting(false)
          }
        }}
      />
    </div>
  )
}
