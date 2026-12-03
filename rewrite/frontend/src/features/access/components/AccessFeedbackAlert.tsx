import { AlertCircle, CheckCircle2 } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'

export interface MutationFeedback {
  kind: 'success' | 'error'
  title: string
  message: string
  code?: string | null
  requestId?: string | null
}

export function AccessFeedbackAlert({
  feedback,
}: {
  feedback: MutationFeedback | null
}) {
  if (!feedback) {
    return null
  }

  if (feedback.kind === 'success') {
    return (
      <Alert className="border-primary/30 bg-primary/5 text-foreground">
        <CheckCircle2 aria-hidden="true" className="text-primary" />
        <AlertTitle>{feedback.title}</AlertTitle>
        <AlertDescription>
          <p>{feedback.message}</p>
          {feedback.requestId && (
            <p className="mt-1 font-mono text-xs text-muted-foreground">
              ID permintaan: {feedback.requestId}
            </p>
          )}
        </AlertDescription>
      </Alert>
    )
  }

  return (
    <Alert
      variant="destructive"
      className="border-destructive/30 bg-destructive/5"
    >
      <AlertCircle aria-hidden="true" />
      <AlertTitle className="flex flex-wrap items-center justify-between gap-2">
        <span>{feedback.title}</span>
        {feedback.code && (
          <span className="rounded bg-destructive/15 px-1.5 py-0.5 font-mono text-[11px]">
            {feedback.code}
          </span>
        )}
      </AlertTitle>
      <AlertDescription>
        <p>{feedback.message}</p>
        {feedback.requestId && (
          <p className="mt-1 font-mono text-xs opacity-90">
            ID permintaan: {feedback.requestId}
          </p>
        )}
      </AlertDescription>
    </Alert>
  )
}
