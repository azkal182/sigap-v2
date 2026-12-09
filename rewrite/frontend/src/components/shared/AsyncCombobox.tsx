import { useEffect, useId, useRef, useState } from 'react'
import { Check, Loader2, Search, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

export interface AsyncComboboxOption {
  value: string
  label: string
  description?: string
}

export interface AsyncComboboxProps {
  id?: string
  value: string
  selectedOption?: AsyncComboboxOption | null
  onSelect: (option: AsyncComboboxOption | null) => void
  loadOptions: (query: string) => Promise<AsyncComboboxOption[]>
  placeholder?: string
  emptyMessage?: string
  minChars?: number
  debounceMs?: number
  disabled?: boolean
  invalid?: boolean
  className?: string
}

export function AsyncCombobox({
  id,
  value,
  selectedOption = null,
  onSelect,
  loadOptions,
  placeholder = 'Ketik untuk mencari...',
  emptyMessage = 'Tidak ada hasil yang cocok.',
  minChars = 1,
  debounceMs = 250,
  disabled = false,
  invalid = false,
  className,
}: AsyncComboboxProps) {
  const generatedId = useId()
  const listboxId = `${id ?? generatedId}-listbox`
  const containerRef = useRef<HTMLDivElement>(null)
  const loadOptionsRef = useRef(loadOptions)

  const [query, setQuery] = useState('')
  const [open, setOpen] = useState(false)
  const [options, setOptions] = useState<AsyncComboboxOption[]>([])
  const [loading, setLoading] = useState(false)
  const [errorText, setErrorText] = useState<string | null>(null)
  const [highlightedIndex, setHighlightedIndex] = useState(0)

  useEffect(() => {
    loadOptionsRef.current = loadOptions
  }, [loadOptions])

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false)
      }
    }
    document.addEventListener('mousedown', handleOutsideClick)
    return () => document.removeEventListener('mousedown', handleOutsideClick)
  }, [])

  useEffect(() => {
    if (!open || disabled) return
    const trimmed = query.trim()
    if (trimmed.length < minChars) {
      return
    }

    let cancelled = false
    const timer = window.setTimeout(() => {
      if (cancelled) return
      setLoading(true)
      setErrorText(null)
      loadOptionsRef
        .current(trimmed)
        .then((items) => {
          if (cancelled) return
          setOptions(items)
          setHighlightedIndex(0)
        })
        .catch(() => {
          if (cancelled) return
          setOptions([])
          setErrorText('Gagal memuat daftar pilihan.')
        })
        .finally(() => {
          if (!cancelled) setLoading(false)
        })
    }, debounceMs)

    return () => {
      cancelled = true
      window.clearTimeout(timer)
    }
  }, [debounceMs, disabled, minChars, open, query])

  const handleChoose = (option: AsyncComboboxOption) => {
    onSelect(option)
    setQuery('')
    setOpen(false)
  }

  const handleClear = () => {
    onSelect(null)
    setQuery('')
    setOptions([])
  }

  const handleKeyDown = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open) {
      if (event.key === 'ArrowDown') {
        setOpen(true)
      }
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      setHighlightedIndex((prev) =>
        options.length === 0 ? 0 : (prev + 1) % options.length,
      )
    } else if (event.key === 'ArrowUp') {
      event.preventDefault()
      setHighlightedIndex((prev) =>
        options.length === 0
          ? 0
          : (prev - 1 + options.length) % options.length,
      )
    } else if (event.key === 'Enter' && options[highlightedIndex]) {
      event.preventDefault()
      handleChoose(options[highlightedIndex])
    } else if (event.key === 'Escape') {
      setOpen(false)
    }
  }

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      {value && selectedOption ? (
        <div
          className={cn(
            'flex min-h-8 items-center justify-between gap-2 rounded-lg border border-input bg-background px-2.5 py-1 text-sm',
            invalid && 'border-destructive',
          )}
        >
          <div className="min-w-0 flex-1">
            <p className="truncate font-medium text-foreground">
              {selectedOption.label}
            </p>
            {selectedOption.description && (
              <p className="truncate text-xs text-muted-foreground">
                {selectedOption.description}
              </p>
            )}
          </div>
          {!disabled && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              aria-label="Hapus pilihan"
              onClick={handleClear}
            >
              <X aria-hidden="true" className="size-3.5" />
            </Button>
          )}
        </div>
      ) : (
        <div className="relative">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-3.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            id={id}
            role="combobox"
            aria-expanded={open}
            aria-controls={listboxId}
            aria-autocomplete="list"
            aria-invalid={invalid || undefined}
            autoComplete="off"
            disabled={disabled}
            placeholder={placeholder}
            value={query}
            onFocus={() => setOpen(true)}
            onChange={(event) => {
              const nextQuery = event.target.value
              setQuery(nextQuery)
              if (nextQuery.trim().length < minChars) {
                setOptions([])
                setLoading(false)
                setErrorText(null)
              }
              setOpen(true)
            }}
            onKeyDown={handleKeyDown}
            className="pl-8 pr-8"
          />
          {loading && (
            <Loader2
              aria-hidden="true"
              className="pointer-events-none absolute top-1/2 right-2.5 size-3.5 -translate-y-1/2 animate-spin text-muted-foreground"
            />
          )}
        </div>
      )}

      {open && !value && (
        <div
          id={listboxId}
          role="listbox"
          className="absolute z-50 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-border bg-popover p-1 text-sm text-popover-foreground shadow-md"
        >
          {query.trim().length < minChars ? (
            <p className="px-2.5 py-2 text-xs text-muted-foreground">
              Ketik minimal {minChars} karakter untuk mencari.
            </p>
          ) : loading ? (
            <p className="px-2.5 py-2 text-xs text-muted-foreground">
              Mencari...
            </p>
          ) : errorText ? (
            <p className="px-2.5 py-2 text-xs text-destructive">{errorText}</p>
          ) : options.length === 0 ? (
            <p className="px-2.5 py-2 text-xs text-muted-foreground">
              {emptyMessage}
            </p>
          ) : (
            options.map((option, idx) => {
              const isHighlighted = idx === highlightedIndex
              const isSelected = option.value === value
              return (
                <button
                  key={option.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onMouseEnter={() => setHighlightedIndex(idx)}
                  onClick={() => handleChoose(option)}
                  className={cn(
                    'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left transition-colors',
                    isHighlighted
                      ? 'bg-accent text-accent-foreground'
                      : 'hover:bg-accent/60',
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{option.label}</p>
                    {option.description && (
                      <p className="truncate text-xs text-muted-foreground">
                        {option.description}
                      </p>
                    )}
                  </div>
                  {isSelected && (
                    <Check
                      aria-hidden="true"
                      className="size-3.5 shrink-0 text-primary"
                    />
                  )}
                </button>
              )
            })
          )}
        </div>
      )}
    </div>
  )
}
