import { Award, Loader2, RefreshCw } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table'
import { useAuthSession } from '@/features/auth'
import { useStudentAcademicProgress } from '../hooks/use-student-academic-progress'

export function StudentAcademicProgressPanel({
  studentId,
}: {
  studentId: string
}) {
  const { refreshSession } = useAuthSession()
  const { status, progress, errorMessage, reload } = useStudentAcademicProgress(
    studentId,
    Boolean(studentId),
    () => {
      void refreshSession()
    },
  )

  return (
    <Card>
      <CardHeader className="border-b border-border/70">
        <div className="min-w-0">
          <CardTitle className="flex items-center gap-2 text-base">
            <Award aria-hidden="true" size={16} className="text-primary" />
            Progres SKS &amp; Hasil Ujian
          </CardTitle>
          <CardDescription>
            Hanya SKS dengan status <strong>Lulus</strong> (nilai &ge; KKM versi
            saat ujian) yang dihitung tercapai pada progres fan aktif.
          </CardDescription>
        </div>
        <CardAction>
          <Button
            type="button"
            size="xs"
            variant="outline"
            disabled={status === 'loading'}
            onClick={() => void reload()}
          >
            <RefreshCw
              aria-hidden="true"
              size={13}
              className={status === 'loading' ? 'animate-spin' : undefined}
            />
            Muat Ulang
          </Button>
        </CardAction>
      </CardHeader>

      <CardContent className="space-y-4 pt-4">
        {status === 'loading' || status === 'idle' ? (
          <div className="flex items-center justify-center gap-2 py-6 text-xs text-muted-foreground">
            <Loader2 aria-hidden="true" size={14} className="animate-spin" />
            Memuat progres SKS…
          </div>
        ) : status === 'forbidden' ? (
          <p className="text-xs text-muted-foreground">
            Progres SKS memerlukan izin akses santri atau ujian dalam cakupan
            asrama Anda.
          </p>
        ) : status === 'error' || !progress ? (
          <p className="text-xs text-destructive">
            {errorMessage ?? 'Gagal memuat progres SKS santri.'}
          </p>
        ) : (
          <>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-lg border border-border/70 bg-muted/15 p-3">
                <p className="text-[11px] text-muted-foreground">Fan Aktif</p>
                <p className="mt-0.5 text-sm font-semibold">
                  {progress.trackName ?? 'Belum ditempatkan'}
                </p>
                <p className="text-[11px] text-muted-foreground">
                  {progress.className ?? 'Tanpa kelas'}
                </p>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/15 p-3">
                <p className="text-[11px] text-muted-foreground">SKS Lulus</p>
                <p className="mt-0.5 text-lg font-semibold">
                  {progress.passedTrackSks} / {progress.totalTrackSks}
                </p>
              </div>
              <div className="rounded-lg border border-border/70 bg-muted/15 p-3">
                <p className="text-[11px] text-muted-foreground">
                  Persentase Capaian
                </p>
                <p className="mt-0.5 text-lg font-semibold">
                  {progress.completionPercent}%
                </p>
              </div>
            </div>

            {progress.trackItems.length === 0 ? (
              <p className="text-xs text-muted-foreground">
                Belum ada daftar SKS aktif pada fan santri saat ini.
              </p>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>SKS</TableHead>
                      <TableHead>KKM</TableHead>
                      <TableHead>Nilai Terbaik / Terakhir</TableHead>
                      <TableHead>Percobaan</TableHead>
                      <TableHead>Status</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {progress.trackItems.map((item) => (
                      <TableRow key={item.sksVersionId}>
                        <TableCell className="text-xs font-medium">
                          {item.sksName}
                        </TableCell>
                        <TableCell className="text-xs">
                          {item.passingGrade}
                        </TableCell>
                        <TableCell className="text-xs">
                          {item.bestScore !== null
                            ? `${item.bestScore} / ${item.latestScore ?? '—'}`
                            : '—'}
                        </TableCell>
                        <TableCell className="text-xs">
                          {item.attemptCount}x
                        </TableCell>
                        <TableCell>
                          {item.passed ? (
                            <Badge
                              variant="outline"
                              className="border-emerald-500/40 bg-emerald-500/10 text-emerald-900 dark:text-emerald-200"
                            >
                              Lulus
                            </Badge>
                          ) : item.hasPendingRegistration ? (
                            <Badge
                              variant="outline"
                              className="border-sky-500/40 bg-sky-500/10 text-sky-900 dark:text-sky-200"
                            >
                              Terdaftar
                            </Badge>
                          ) : item.attemptCount > 0 ? (
                            <Badge variant="destructive">Belum Lulus</Badge>
                          ) : (
                            <Badge variant="outline">Belum Ujian</Badge>
                          )}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  )
}
