import { AlertCircle, CheckCircle2, Info } from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'

export interface TeachingMutationFeedback {
  kind: 'success' | 'warning' | 'error'
  title: string
  message: string
  code?: string | null
  requestId?: string | null
}

export function TeachingFeedbackAlert({
  feedback,
}: {
  feedback: TeachingMutationFeedback | null
}) {
  if (!feedback) {
    return null
  }

  if (feedback.kind === 'success') {
    return (
      <Alert className="border-emerald-500/40 bg-emerald-500/10 text-emerald-950 dark:text-emerald-100">
        <CheckCircle2 aria-hidden="true" className="text-emerald-600" />
        <AlertTitle>{feedback.title}</AlertTitle>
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

  if (feedback.kind === 'warning') {
    return (
      <Alert className="border-amber-500/40 bg-amber-500/10 text-amber-950 dark:text-amber-100">
        <Info aria-hidden="true" className="text-amber-600" />
        <AlertTitle>
          {feedback.title}
          {feedback.code ? ` (${feedback.code})` : ''}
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

  return (
    <Alert
      variant="destructive"
      className="border-destructive/30 bg-destructive/5"
    >
      <AlertCircle aria-hidden="true" />
      <AlertTitle>
        {feedback.title}
        {feedback.code ? ` (${feedback.code})` : ''}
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
