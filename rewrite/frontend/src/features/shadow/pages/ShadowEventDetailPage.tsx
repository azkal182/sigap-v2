import { ArrowLeft } from 'lucide-react'
import { Link, useParams } from 'react-router'
import { buttonVariants } from '@/components/ui/button'
import { useAuthSession } from '@/features/auth'
import { ShadowEventDetailPanel } from '../components/ShadowEventDetailPanel'
import { useShadowEventDetail } from '../hooks/use-shadow-event-detail'

export function ShadowEventDetailPage() {
  const { id = '' } = useParams<{ id: string }>()
  const { refreshSession } = useAuthSession()

  const detail = useShadowEventDetail(id, Boolean(id), () => {
    void refreshSession()
  })

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-3 border-b border-border/70 pb-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-xs font-semibold tracking-wider text-primary uppercase">
            OBSERVABILITY &amp; SHADOW (V1s)
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Detail Event Shadow
          </h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Penelusuran metadata eksekusi, perbandingan hasil, dan penjadwalan
            ulang event gagal.
          </p>
        </div>

        <Link
          to="/admin/shadow"
          className={buttonVariants({ size: 'sm', variant: 'outline' })}
        >
          <ArrowLeft aria-hidden="true" size={14} />
          Kembali ke Monitoring Shadow
        </Link>
      </div>

      <ShadowEventDetailPanel
        eventId={id}
        status={detail.status}
        data={detail.data}
        requestId={detail.requestId}
        errorCode={detail.errorCode}
        errorMessage={detail.errorMessage}
        onReload={detail.reload}
        onUnauthenticated={() => {
          void refreshSession()
        }}
      />
    </div>
  )
}
