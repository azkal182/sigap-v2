import { AlertTriangle, Check, Loader2, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { ScheduleConflict } from '../api/teaching'

export interface ScheduleConflictsBoxProps {
  title: string
  description: string
  conflicts: ScheduleConflict[]
  requestId: string | null
  confirmLabel: string
  isSubmitting: boolean
  onConfirm: () => void
  onCancel: () => void
}

export function ScheduleConflictsBox({
  title,
  description,
  conflicts,
  requestId,
  confirmLabel,
  isSubmitting,
  onConfirm,
  onCancel,
}: ScheduleConflictsBoxProps) {
  return (
    <div
      role="alert"
      className="space-y-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-4 text-amber-950 dark:text-amber-100"
    >
      <div className="flex items-start gap-2.5">
        <AlertTriangle
          aria-hidden="true"
          size={18}
          className="mt-0.5 shrink-0 text-amber-600 dark:text-amber-400"
        />
        <div className="min-w-0 flex-1 space-y-1">
          <h4 className="text-sm font-semibold">{title}</h4>
          <p className="text-xs leading-relaxed">
            <strong>Perubahan belum tersimpan.</strong> {description}
          </p>
          {requestId && (
            <p className="font-mono text-[11px] opacity-85">
              ID permintaan pratinjau: {requestId}
            </p>
          )}
        </div>
      </div>

      <div className="space-y-1.5">
        <p className="text-xs font-semibold">
          Daftar jadwal yang bentrok ({conflicts.length}):
        </p>
        <ul className="max-h-60 space-y-1.5 overflow-y-auto pr-1">
          {conflicts.map((conflict) => (
            <li
              key={conflict.id}
              className="rounded-lg border border-amber-500/30 bg-background/80 px-3 py-2 text-xs text-foreground"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold">
                  {conflict.subjectName} — {conflict.className}
                </span>
                <span className="font-mono text-[11px] text-muted-foreground">
                  {conflict.startTime} – {conflict.endTime} WIB
                </span>
              </div>
              <div className="mt-0.5 flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>Pengajar: {conflict.teacherName}</span>
                <span className="font-mono">ID: {conflict.id}</span>
              </div>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={isSubmitting}
          onClick={onCancel}
        >
          <X aria-hidden="true" size={14} />
          Batal
        </Button>
        <Button
          type="button"
          size="sm"
          disabled={isSubmitting}
          onClick={onConfirm}
        >
          {isSubmitting ? (
            <>
              <Loader2 aria-hidden="true" size={14} className="animate-spin" />
              Mengonfirmasi…
            </>
          ) : (
            <>
              <Check aria-hidden="true" size={14} />
              {confirmLabel}
            </>
          )}
        </Button>
      </div>
    </div>
  )
}
