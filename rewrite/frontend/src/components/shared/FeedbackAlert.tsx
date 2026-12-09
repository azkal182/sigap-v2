import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'

export interface FeedbackMessage {
  kind: 'success' | 'warning' | 'error' | 'info'
  title: string
  message: string
  code?: string | null
  requestId?: string | null
}

export function FeedbackAlert({
  feedback,
  onDismiss,
}: {
  feedback: FeedbackMessage | null
  onDismiss?: () => void
}) {
  if (!feedback) return null

  const icon =
    feedback.kind === 'success' ? (
      <CheckCircle2 aria-hidden="true" className="text-emerald-600" />
    ) : feedback.kind === 'warning' ? (
      <Info aria-hidden="true" className="text-amber-600" />
    ) : feedback.kind === 'info' ? (
      <Info aria-hidden="true" className="text-primary" />
    ) : (
      <AlertCircle aria-hidden="true" />
    )

  const className =
    feedback.kind === 'success'
      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100'
      : feedback.kind === 'warning'
        ? 'border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100'
        : feedback.kind === 'info'
          ? 'border-primary/30 bg-primary/5'
          : 'border-destructive/30 bg-destructive/5'

  return (
    <Alert
      variant={feedback.kind === 'error' ? 'destructive' : 'default'}
      className={className}
    >
      {icon}
      <div className="flex w-full items-start justify-between gap-2">
        <div className="min-w-0 flex-1">
          <AlertTitle>
            {feedback.title}
            {feedback.code ? ` (${feedback.code})` : ''}
          </AlertTitle>
          <AlertDescription>
            <p>{feedback.message}</p>
            {feedback.requestId && (
              <p className="mt-1 font-mono text-xs opacity-85">
                ID permintaan: {feedback.requestId}
              </p>
            )}
          </AlertDescription>
        </div>
        {onDismiss && (
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            aria-label="Tutup pesan"
            onClick={onDismiss}
          >
            <X aria-hidden="true" className="size-3.5" />
          </Button>
        )}
      </div>
    </Alert>
  )
}
