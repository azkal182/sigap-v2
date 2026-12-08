import { useEffect, useState } from 'react'
import { CheckCircle2, ClipboardList, Download, ExternalLink, Plus } from 'lucide-react'
import { Link } from 'react-router'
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
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
  type SurveyPeriod,
  type SurveyPeriodStats,
} from '../api/surveys'

const DEFAULT_TEMPLATE = {
  version: 1,
  title: 'Survei Evaluasi Pembelajaran',
  fields: [
    {
      key: 'kualitas_pengajaran',
      label: 'Kualitas Pengajaran & Materi',
      type: 'rating_5',
      required: true,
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
  ],
}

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
  const [stats, setStats] = useState<SurveyPeriodStats | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [reloadTick, setReloadTick] = useState(0)

  // New period form
  const [name, setName] = useState('')
  const [title, setTitle] = useState(DEFAULT_TEMPLATE.title)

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

  async function handleCreatePeriod() {
    setError(null)
    setNotice(null)
    try {
      const created = await createSurveyPeriod({
        name: name.trim(),
        startsAt: null,
        endsAt: null,
        template: { ...DEFAULT_TEMPLATE, title: title.trim() || DEFAULT_TEMPLATE.title },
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
            <div className="md:col-span-2">
              <Button
                type="button"
                onClick={() => void handleCreatePeriod()}
                disabled={!name.trim()}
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
                          onClick={() => void handleActivate(p.id)}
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
            </div>
          </CardContent>
        </Card>
      )}
    </div>
  )
}
