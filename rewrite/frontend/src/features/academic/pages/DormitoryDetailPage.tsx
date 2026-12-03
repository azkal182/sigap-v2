import {
  AlertCircle,
  ArrowLeft,
  Building2,
  Loader2,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button, buttonVariants } from '@/components/ui/button'
import {
  Card,
  CardAction,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from '@/components/ui/card'
import { useMyAccess } from '@/features/access'
import { useAuthSession } from '@/features/auth'
import type { AcademicMutationFeedback } from '../components/AcademicFeedbackAlert'
import {
  DormitoryStructureWorkspace,
  type TrackSubTab,
} from '../components/DormitoryStructureWorkspace'
import { useDormitoryStructure } from '../hooks/use-dormitory-structure'

export function DormitoryDetailPage() {
  const { id = '' } = useParams<{ id: string }>()
  const { refreshSession } = useAuthSession()
  const access = useMyAccess()

  const [prevId, setPrevId] = useState(id)
  const [feedback, setFeedback] = useState<AcademicMutationFeedback | null>(
    null,
  )
  const [selectedTrackId, setSelectedTrackId] = useState('')
  const [activeSubTab, setActiveSubTab] = useState<TrackSubTab>('classes')

  if (prevId !== id) {
    setPrevId(id)
    setFeedback(null)
    setSelectedTrackId('')
    setActiveSubTab('classes')
  }

  const handleUnauthenticated = () => {
    void refreshSession()
  }

  const data = useDormitoryStructure(id, handleUnauthenticated)
  const canEdit =
    access.status === 'ready' && access.hasPermission('dormitory', 'edit')

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-2 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            STRUKTUR AKADEMIK
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Detail Asrama &amp; Struktur Kurikulum
          </h1>
        </div>
        <p className="text-xs text-muted-foreground">
          Fan, kelas, mata pelajaran, dan versi SKS mengikuti cakupan asrama
          Anda
        </p>
      </div>

      {data.status === 'loading' ? (
        <Card className="shadow-xs">
          <CardContent className="flex flex-col items-center justify-center gap-2.5 py-14 text-center">
            <Loader2
              aria-hidden="true"
              className="animate-spin text-primary"
              size={24}
            />
            <p role="status" aria-live="polite" className="text-sm font-medium">
              Memuat struktur asrama…
            </p>
            <p className="text-xs text-muted-foreground">
              Mengambil data asrama, fan, kelas, mata pelajaran, dan SKS.
            </p>
          </CardContent>
        </Card>
      ) : data.status === 'forbidden' ? (
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <ShieldAlert aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Akses Struktur Asrama Ditolak</CardTitle>
                  <Badge variant="destructive">
                    {data.errorCode ?? 'FORBIDDEN'}
                  </Badge>
                </div>
                <CardDescription>
                  Anda tidak memiliki izin melihat struktur asrama ini.
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Link
                to="/academic/dormitories"
                className={buttonVariants({ size: 'sm', variant: 'outline' })}
              >
                <ArrowLeft aria-hidden="true" size={14} />
                Kembali
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>Otorisasi Ditolak</AlertTitle>
              <AlertDescription>
                <p>{data.errorMessage ?? 'Akses ditolak.'}</p>
                {data.requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {data.requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      ) : data.status === 'not-found' ? (
        <Card className="shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
                <Building2 aria-hidden="true" size={20} />
              </div>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <CardTitle>Asrama Tidak Ditemukan</CardTitle>
                  <Badge variant="outline">
                    {data.errorCode ?? 'NOT_FOUND'}
                  </Badge>
                </div>
                <CardDescription>
                  Asrama tidak ditemukan atau berada di luar cakupan kelompok
                  dan asrama akun Anda.
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Link
                to="/academic/dormitories"
                className={buttonVariants({ size: 'sm', variant: 'outline' })}
              >
                <ArrowLeft aria-hidden="true" size={14} />
                Daftar Asrama
              </Link>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Alert className="bg-muted/30">
              <AlertCircle aria-hidden="true" />
              <AlertTitle>Data Tidak Tersedia</AlertTitle>
              <AlertDescription>
                <p>
                  {data.errorMessage ??
                    'Data asrama tidak ditemukan atau disembunyikan oleh cakupan akses.'}
                </p>
                {data.requestId && (
                  <p className="mt-1 font-mono text-xs text-muted-foreground">
                    ID permintaan: {data.requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      ) : data.status === 'error' || !data.dormitory || !data.structure ? (
        <Card className="border-destructive/30 shadow-xs">
          <CardHeader>
            <div className="flex items-start gap-3.5">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
                <AlertCircle aria-hidden="true" size={20} />
              </div>
              <div>
                <CardTitle>Gagal Memuat Struktur Asrama</CardTitle>
                <CardDescription>
                  Terjadi gangguan saat memuat struktur asrama dari server.
                </CardDescription>
              </div>
            </div>
            <CardAction>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => void data.retry()}
              >
                <RefreshCw aria-hidden="true" size={14} />
                Coba lagi
              </Button>
            </CardAction>
          </CardHeader>
          <CardContent>
            <Alert
              variant="destructive"
              className="border-destructive/30 bg-destructive/5"
            >
              <AlertCircle aria-hidden="true" />
              <AlertTitle>
                {data.errorCode ?? 'SERVICE_UNAVAILABLE'}
              </AlertTitle>
              <AlertDescription>
                <p>{data.errorMessage ?? 'Layanan belum tersedia.'}</p>
                {data.requestId && (
                  <p className="mt-1 font-mono text-xs opacity-90">
                    ID permintaan: {data.requestId}
                  </p>
                )}
              </AlertDescription>
            </Alert>
          </CardContent>
        </Card>
      ) : (
        <DormitoryStructureWorkspace
          key={`${data.dormitory.id}-${data.dormitory.name}-${data.dormitory.level ?? ''}-${feedback?.requestId ?? 'init'}`}
          dormitory={data.dormitory}
          structure={data.structure}
          requestId={data.requestId}
          canEdit={canEdit}
          initialFeedback={feedback}
          selectedTrackId={selectedTrackId}
          activeSubTab={activeSubTab}
          onSelectTrackId={setSelectedTrackId}
          onSelectSubTab={setActiveSubTab}
          onRefreshStructure={async (nextFeedback, refreshAccessToo) => {
            setFeedback(nextFeedback)
            if (refreshAccessToo) {
              await Promise.all([data.retry(), access.refreshAccess()])
            } else {
              await data.retry()
            }
          }}
          onUnauthenticated={handleUnauthenticated}
        />
      )}
    </div>
  )
}
