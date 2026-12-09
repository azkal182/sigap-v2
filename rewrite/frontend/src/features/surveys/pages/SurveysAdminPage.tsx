import { useEffect, useState } from 'react'
import { CheckCircle2, ClipboardList, Download, ExternalLink, Plus, Trash2 } from 'lucide-react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { ConfirmDialog } from '@/components/shared'
import { useMyAccess } from '@/features/access'
import { ApiClientError } from '@/lib/api-client'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { Checkbox } from '@/components/ui/checkbox'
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
  activateSurveyPeriod,
  createSurveyPeriod,
  getSurveyPeriodStats,
  listSurveyPeriods,
  surveyCommentsCsvUrl,
  type SurveyFieldDef,
  type SurveyPeriod,
  type SurveyPeriodStats,
} from '../api/surveys'

const DEFAULT_FIELDS: SurveyFieldDef[] = [
  {
    key: 'kualitas_pengajaran',
    label: 'Kualitas Pengajaran & Materi',
    type: 'rating_5',
    required: true,
    comment: {
      enabled: true,
      key: 'kualitas_pengajaran_note',
      label: 'Komentar / Alasan Penilaian',
      required: false,
    },
  },
  {
    key: 'kenyamanan_kelas',
    label: 'Kenyamanan Lingkungan Belajar',
    type: 'rating_5',
    required: false,
  },
  {
    key: 'rekomendasi_nps',
    label: 'Seberapa besar Anda merekomendasikan program ini? (0-10)',
    type: 'nps_11',
    required: false,
  },
  {
    key: 'saran_masukan',
    label: 'Saran & Masukan',
    type: 'text_long',
    required: false,
  },
]

const DEFAULT_TEMPLATE_TITLE = 'Survei Evaluasi Pembelajaran'

function errMsg(err: unknown): string {
  if (err instanceof ApiClientError) return err.message
  return 'Terjadi kesalahan saat memproses data survei.'
}

export function SurveysAdminPage() {
  const access = useMyAccess()
  const isFullAdmin =
    access.status === 'ready' &&
    access.hasPermission('survey', 'manage') &&
    access.groupScopes.includes('PUTRA') &&
    access.groupScopes.includes('PUTRI')

  const [periods, setPeriods] = useState<SurveyPeriod[]>([])
  const [selectedId, setSelectedId] = useState<string>('')
  const [confirmActivateTarget, setConfirmActivateTarget] =
    useState<SurveyPeriod | null>(null)
  const [activating, setActivating] = useState(false)
  const [stats, setStats] = useState<SurveyPeriodStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  // New period form
  const [name, setName] = useState('')
  const [title, setTitle] = useState(DEFAULT_TEMPLATE_TITLE)
  const [fields, setFields] = useState<SurveyFieldDef[]>(DEFAULT_FIELDS)
  const [newFieldLabel, setNewFieldLabel] = useState('')
  const [newFieldType, setNewFieldType] = useState<'rating_5' | 'nps_11' | 'text_long'>('rating_5')
  const [newFieldWithComment, setNewFieldWithComment] = useState(true)

  useEffect(() => {
    const controller = new AbortController()
    async function load() {
      try {
        const list = await listSurveyPeriods(controller.signal)
        if (controller.signal.aborted) return
        setPeriods(list)
        setError(null)
        setSelectedId((prev) => prev || list[0]?.id || '')
      } catch (err) {
        if (controller.signal.aborted) return
        setError(errMsg(err))
      } finally {
        if (!controller.signal.aborted) setLoading(false)
      }
    }
    void load()
    return () => {
      controller.abort()
    }
  }, [reloadTick])

  useEffect(() => {
    if (!selectedId) return
    const controller = new AbortController()
    async function loadStats() {
      try {
        const s = await getSurveyPeriodStats(selectedId, controller.signal)
        if (controller.signal.aborted) return
        setStats(s)
      } catch (err) {
        if (controller.signal.aborted) return
        setError(errMsg(err))
      }
    }
    void loadStats()
    return () => {
      controller.abort()
    }
  }, [selectedId, reloadTick])

  function handleAddField() {
    const label = newFieldLabel.trim()
    if (!label) return
    const slug = label
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_|_$/g, '')
      .slice(0, 40)
    const key = `${slug || 'pertanyaan'}_${fields.length + 1}`
    const next: SurveyFieldDef = {
      key,
      label,
      type: newFieldType,
      required: false,
      ...(newFieldType === 'rating_5' && newFieldWithComment
        ? {
            comment: {
              enabled: true,
              key: `${key}_note`,
              label: 'Komentar / Alasan Penilaian',
              required: false,
            },
          }
        : {}),
    }
    setFields((prev) => [...prev, next])
    setNewFieldLabel('')
  }

  async function handleCreatePeriod() {
    setError(null)
    setNotice(null)
    if (fields.length === 0) {
      setError('Minimal harus ada 1 pertanyaan pada template survei.')
      return
    }
    try {
      const created = await createSurveyPeriod({
        name: name.trim(),
        startsAt: null,
        endsAt: null,
        template: {
          version: 1,
          title: title.trim() || DEFAULT_TEMPLATE_TITLE,
          fields,
        },
      })
      setName('')
      setSelectedId(created.id)
      setNotice(`Periode survei "${created.name}" berhasil dibuat.`)
      setReloadTick((t) => t + 1)
    } catch (err) {
      setError(errMsg(err))
    }
  }

  async function handleActivate(id: string) {
    setError(null)
    setNotice(null)
    try {
      const activated = await activateSurveyPeriod(id)
      setNotice(`Periode "${activated.name}" sekarang aktif untuk responden publik.`)
      setReloadTick((t) => t + 1)
    } catch (err) {
      setError(errMsg(err))
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">
            Survei &amp; Periode
          </h1>
          <p className="text-sm text-muted-foreground">
            Kelola periode survei, aktivasi responden publik (tanpa login
            santri), statistik rata-rata per pertanyaan, dan ekspor komentar
            CSV.
          </p>
        </div>
        <Link to="/survey" className={buttonVariants({ variant: 'outline' })}>
          <ExternalLink className="mr-2 size-4" />
          Buka Halaman Survei Publik
        </Link>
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

      {isFullAdmin && (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Buat Periode Survei Baru</CardTitle>
            <CardDescription>
              Menggunakan template standar (rating 1–5, NPS 0–10, dan saran
              teks). Periode baru dibuat nonaktif hingga diaktifkan secara
              eksplisit.
            </CardDescription>
          </CardHeader>
          <CardContent className="grid gap-4 md:grid-cols-2">
            <div className="space-y-2">
              <Label htmlFor="survey-period-name">Nama Periode</Label>
              <Input
                id="survey-period-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Contoh: Survei Semester Ganjil 2026"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="survey-period-title">Judul Formulir</Label>
              <Input
                id="survey-period-title"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>
            <div className="space-y-2 md:col-span-2">
              <Label>Daftar Pertanyaan Template ({fields.length})</Label>
              <div className="space-y-2 rounded-lg border p-3">
                {fields.map((f, idx) => (
                  <div
                    key={f.key}
                    className="flex items-center justify-between gap-2 text-sm"
                  >
                    <div>
                      <span className="font-medium">{f.label}</span>{' '}
                      <Badge variant="outline">{f.type}</Badge>
                      {f.comment?.enabled && (
                        <Badge variant="secondary" className="ml-1">
                          + Komentar
                        </Badge>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={`Hapus pertanyaan ${f.label}`}
                      title="Hapus pertanyaan"
                      onClick={() =>
                        setFields((prev) => prev.filter((_, i) => i !== idx))
                      }
                    >
                      <Trash2 aria-hidden="true" className="size-4" />
                    </Button>
                  </div>
                ))}
                <div className="grid gap-2 pt-2 border-t md:grid-cols-4">
                  <Input
                    value={newFieldLabel}
                    onChange={(e) => setNewFieldLabel(e.target.value)}
                    placeholder="Tambah pertanyaan baru..."
                    className="md:col-span-2"
                  />
                  <Select
                    value={newFieldType}
                    onValueChange={(v) =>
                      setNewFieldType(
                        (v as 'rating_5' | 'nps_11' | 'text_long') ?? 'rating_5',
                      )
                    }
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="rating_5">Rating 1–5</SelectItem>
                      <SelectItem value="nps_11">NPS 0–10</SelectItem>
                      <SelectItem value="text_long">Teks Panjang</SelectItem>
                    </SelectContent>
                  </Select>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={handleAddField}
                    disabled={!newFieldLabel.trim()}
                  >
                    <Plus className="mr-1 size-4" />
                    Tambah Field
                  </Button>
                </div>
                {newFieldType === 'rating_5' && (
                  <div className="flex items-center gap-2 text-xs text-muted-foreground">
                    <Checkbox
                      id="survey-new-field-comment"
                      checked={newFieldWithComment}
                      onCheckedChange={(checked) =>
                        setNewFieldWithComment(Boolean(checked))
                      }
                    />
                    <label
                      htmlFor="survey-new-field-comment"
                      className="cursor-pointer"
                    >
                      Sertakan kolom komentar pada field rating ini
                    </label>
                  </div>
                )}
              </div>
            </div>
            <div className="md:col-span-2">
              <Button
                type="button"
                onClick={() => void handleCreatePeriod()}
                disabled={!name.trim() || fields.length === 0}
              >
                <Plus className="mr-2 size-4" />
                Buat Periode Survei
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            <ClipboardList className="mr-2 inline size-4" />
            Daftar Periode Survei
          </CardTitle>
        </CardHeader>
        <CardContent>
          {loading ? (
            <p className="text-sm text-muted-foreground">
              Memuat periode survei...
            </p>
          ) : periods.length === 0 ? (
            <p className="text-sm text-muted-foreground">
              Belum ada periode survei terdaftar.
            </p>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>Nama Periode</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Respons (Cakupan)</TableHead>
                  <TableHead>Aksi</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {periods.map((p) => (
                  <TableRow key={p.id}>
                    <TableCell className="font-medium">{p.name}</TableCell>
                    <TableCell>
                      {p.isActive ? (
                        <Badge>Aktif</Badge>
                      ) : (
                        <Badge variant="secondary">Nonaktif</Badge>
                      )}
                    </TableCell>
                    <TableCell>{p.responseCount}</TableCell>
                    <TableCell className="flex flex-wrap gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={selectedId === p.id ? 'default' : 'outline'}
                        onClick={() => setSelectedId(p.id)}
                      >
                        Lihat Statistik
                      </Button>
                      {isFullAdmin && !p.isActive && (
                        <Button
                          type="button"
                          size="sm"
                          variant="secondary"
                          disabled={activating}
                          onClick={() => setConfirmActivateTarget(p)}
                        >
                          <CheckCircle2 className="mr-1 size-4" />
                          Aktifkan
                        </Button>
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      {stats && (
        <Card>
          <CardHeader className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle className="text-base">
                Statistik: {stats.periodName}
              </CardTitle>
              <CardDescription>
                Total {stats.totalResponses} respons dalam cakupan • Rata-rata
                rating dihitung dari responden yang mengisi pertanyaan terkait.
              </CardDescription>
            </div>
            <a
              href={surveyCommentsCsvUrl(stats.periodId)}
              className={buttonVariants({ variant: 'outline', size: 'sm' })}
            >
              <Download className="mr-2 size-4" />
              Unduh Komentar CSV
            </a>
          </CardHeader>
          <CardContent className="space-y-6">
            <div className="grid gap-4 md:grid-cols-3">
              <div className="rounded-lg border p-4">
                <div className="text-xs text-muted-foreground">
                  Total Respons
                </div>
                <div className="text-2xl font-bold">{stats.totalResponses}</div>
              </div>
              <div className="rounded-lg border p-4">
                <div className="text-xs text-muted-foreground">
                  Rata-rata Rating (Terisi)
                </div>
                <div className="text-2xl font-bold">
                  {stats.overallRatingMean ?? '-'}
                </div>
              </div>
              <div className="rounded-lg border p-4">
                <div className="text-xs text-muted-foreground">
                  Rata-rata Skor Tersimpan (Termasuk Legacy)
                </div>
                <div className="text-2xl font-bold">
                  {stats.storedAvgScoreMean ?? '-'}
                </div>
              </div>
            </div>

            {stats.ratingFields.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">Ringkasan Rating (1–5)</h3>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Pertanyaan</TableHead>
                      <TableHead>Responden Mengisi</TableHead>
                      <TableHead>Rata-rata</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stats.ratingFields.map((f) => (
                      <TableRow key={f.key}>
                        <TableCell>{f.label}</TableCell>
                        <TableCell>{f.answeredCount}</TableCell>
                        <TableCell className="font-semibold">
                          {f.average ?? '-'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            {stats.npsFields.length > 0 && (
              <div className="space-y-2">
                <h3 className="text-sm font-semibold">Ringkasan NPS (0–10)</h3>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Pertanyaan</TableHead>
                      <TableHead>Mengisi</TableHead>
                      <TableHead>Promoter</TableHead>
                      <TableHead>Passive</TableHead>
                      <TableHead>Detractor</TableHead>
                      <TableHead>Skor NPS</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stats.npsFields.map((f) => (
                      <TableRow key={f.key}>
                        <TableCell>{f.label}</TableCell>
                        <TableCell>{f.answeredCount}</TableCell>
                        <TableCell>{f.promoters}</TableCell>
                        <TableCell>{f.passives}</TableCell>
                        <TableCell>{f.detractors}</TableCell>
                        <TableCell className="font-semibold">
                          {f.npsScore ?? '-'}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}

            <div className="space-y-2">
              <h3 className="text-sm font-semibold">
                Komentar &amp; Saran ({stats.comments.length})
              </h3>
              {stats.comments.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Belum ada komentar tertulis pada periode ini.
                </p>
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Santri</TableHead>
                      <TableHead>Asrama</TableHead>
                      <TableHead>Pertanyaan</TableHead>
                      <TableHead>Komentar</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {stats.comments.slice(0, 50).map((c, idx) => (
                      <TableRow key={`${c.responseId}-${c.fieldKey}-${idx}`}>
                        <TableCell>
                          <div className="font-medium">{c.studentName}</div>
                          <div className="text-xs text-muted-foreground">
                            NIS {c.studentNis}
                          </div>
                        </TableCell>
                        <TableCell>{c.dormitoryName ?? '-'}</TableCell>
                        <TableCell className="text-xs">{c.fieldLabel}</TableCell>
                        <TableCell className="text-sm">{c.text}</TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
              {stats.comments.length > 50 && (
                <p className="text-xs text-muted-foreground">
                  Menampilkan 50 komentar pertama dari{' '}
                  <strong>{stats.comments.length}</strong> komentar. Gunakan
                  tombol <strong>Unduh Komentar CSV</strong> untuk melihat
                  seluruh komentar.
                </p>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      <ConfirmDialog
        open={Boolean(confirmActivateTarget)}
        onOpenChange={(open) => {
          if (!open && !activating) setConfirmActivateTarget(null)
        }}
        title="Aktifkan Periode Survei?"
        description={
          confirmActivateTarget
            ? `Mengaktifkan "${confirmActivateTarget.name}" akan otomatis menonaktifkan periode survei publik yang sedang berjalan.`
            : ''
        }
        confirmLabel="Ya, Aktifkan"
        isPending={activating}
        onConfirm={async () => {
          if (!confirmActivateTarget) return
          setActivating(true)
          try {
            await handleActivate(confirmActivateTarget.id)
            toast.success('Periode survei diaktifkan', {
              description: confirmActivateTarget.name,
            })
            setConfirmActivateTarget(null)
          } finally {
            setActivating(false)
          }
        }}
      />
    </div>
  )
}
