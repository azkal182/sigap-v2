import { ChevronLeft, ChevronRight } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface PaginationBarProps {
  page: number
  totalPages: number
  total?: number
  itemLabel?: string
  disabled?: boolean
  onPageChange: (nextPage: number) => void
  className?: string
}

export function PaginationBar({
  page,
  totalPages,
  total,
  itemLabel = 'data',
  disabled = false,
  onPageChange,
  className,
}: PaginationBarProps) {
  const safeTotalPages = Math.max(1, totalPages)

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-between gap-2 pt-3 text-xs text-muted-foreground sm:flex-row',
        className,
      )}
    >
      <p>
        Halaman <strong className="text-foreground">{page}</strong> dari{' '}
        <strong className="text-foreground">{safeTotalPages}</strong>
        {typeof total === 'number' && (
          <>
            {' '}
            · Total <strong className="text-foreground">{total}</strong>{' '}
            {itemLabel}
          </>
        )}
      </p>
      <div className="flex items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(Math.max(1, page - 1))}
        >
          <ChevronLeft aria-hidden="true" className="size-4" />
          <span>Sebelumnya</span>
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={disabled || page >= safeTotalPages}
          onClick={() => onPageChange(Math.min(safeTotalPages, page + 1))}
        >
          <span>Berikutnya</span>
          <ChevronRight aria-hidden="true" className="size-4" />
        </Button>
      </div>
    </div>
  )
}
