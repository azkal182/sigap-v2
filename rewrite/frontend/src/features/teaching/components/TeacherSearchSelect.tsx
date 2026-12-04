import { Loader2, RefreshCw, RotateCcw, Search } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { ApiClientError } from '@/lib/api-client'
import { fetchTeachersList, type TeacherItem } from '../api/teaching'

const EMPTY_SENTINEL = '__empty__'
const DEFAULT_PAGE_SIZE = 50

export interface TeacherSearchSelectProps {
  id: string
  label: string
  value: string
  selectedLabelFallback?: string | null
  dormitoryId?: string
  activeOnly?: boolean
  excludeTeacherId?: string
  allowAll?: boolean
  allLabel?: string
  placeholder?: string
  emptyLabel?: string
  disabled?: boolean
  enabled?: boolean
  errorMessage?: string
  onChange: (teacherId: string, teacher: TeacherItem | null) => void
  onUnauthenticated: () => void
}

interface TeachersPageState {
  scopeKey: string
  items: TeacherItem[]
  page: number
  total: number
  totalPages: number
  loading: boolean
  loadingMore: boolean
  errorMessage: string | null
  errorCode: string | null
  requestId: string | null
}

function createInitialState(
  scopeKey: string,
  loading: boolean,
): TeachersPageState {
  return {
    scopeKey,
    items: [],
    page: 1,
    total: 0,
    totalPages: 0,
    loading,
    loadingMore: false,
    errorMessage: null,
    errorCode: null,
    requestId: null,
  }
}

function mergeTeachersById(
  existing: TeacherItem[],
  incoming: TeacherItem[],
): TeacherItem[] {
  const seen = new Set(existing.map((item) => item.id))
  const merged = [...existing]
  for (const item of incoming) {
    if (!seen.has(item.id)) {
      seen.add(item.id)
      merged.push(item)
    }
  }
  return merged
}

type TeachersPageFetchResult =
  | {
      ok: true
      items: TeacherItem[]
      page: number
      total: number
      totalPages: number
      requestId: string | null
    }
  | {
      ok: false
      errorMessage: string
      errorCode: string | null
      requestId: string | null
    }
  | 'unauthenticated'
  | null

async function resolveTeachersPage(
  params: {
    page: number
    dormitoryId?: string
    activeOnly: boolean
    searchText: string
  },
  signal: AbortSignal,
): Promise<TeachersPageFetchResult> {
  try {
    const res = await fetchTeachersList(
      {
        page: params.page,
        limit: DEFAULT_PAGE_SIZE,
        ...(params.dormitoryId ? { dormitoryId: params.dormitoryId } : {}),
        ...(params.activeOnly ? { active: true } : {}),
        ...(params.searchText ? { search: params.searchText } : {}),
      },
      signal,
    )
    if (signal.aborted) return null
    return {
      ok: true,
      items: res.items,
      page: res.pagination.page,
      total: res.pagination.total,
      totalPages: res.pagination.totalPages,
      requestId: res.requestId || null,
    }
  } catch (error) {
    if (
      signal.aborted ||
      (error instanceof DOMException && error.name === 'AbortError')
    ) {
      return null
    }
    if (error instanceof ApiClientError) {
      if (error.status === 401) return 'unauthenticated'
      return {
        ok: false,
        errorMessage: error.message,
        errorCode: error.code,
        requestId: error.requestId,
      }
    }
    return {
      ok: false,
      errorMessage: 'Gagal memuat daftar pengajar.',
      errorCode: 'SERVICE_UNAVAILABLE',
      requestId: null,
    }
  }
}

export function TeacherSearchSelect({
  id,
  label,
  value,
  selectedLabelFallback,
  dormitoryId,
  activeOnly = false,
  excludeTeacherId,
  allowAll = false,
  allLabel = 'Semua pengajar',
  placeholder = 'Pilih pengajar…',
  emptyLabel = 'Tidak ada pengajar tersedia',
  disabled = false,
  enabled = true,
  errorMessage,
  onChange,
  onUnauthenticated,
}: TeacherSearchSelectProps) {
  const [searchDraft, setSearchDraft] = useState('')
  const [appliedSearch, setAppliedSearch] = useState('')
  const [selectedCache, setSelectedCache] = useState<TeacherItem | null>(null)

  const baseScopeKey = `${enabled ? '1' : '0'}::${dormitoryId ?? ''}::${activeOnly ? '1' : '0'}`
  const [prevBaseScopeKey, setPrevBaseScopeKey] = useState(baseScopeKey)
  if (prevBaseScopeKey !== baseScopeKey) {
    setPrevBaseScopeKey(baseScopeKey)
    setSearchDraft('')
    setAppliedSearch('')
  }

  const scopeKey = `${baseScopeKey}::${appliedSearch}`
  const [state, setState] = useState<TeachersPageState>(() =>
    createInitialState(scopeKey, enabled),
  )

  if (state.scopeKey !== scopeKey) {
    setState(createInitialState(scopeKey, enabled))
  }

  const controllerRef = useRef<AbortController | null>(null)
  const mountedRef = useRef(true)
  const onUnauthenticatedRef = useRef(onUnauthenticated)

  useEffect(() => {
    onUnauthenticatedRef.current = onUnauthenticated
  }, [onUnauthenticated])

  const applyFetchResult = useCallback(
    (
      result: TeachersPageFetchResult,
      targetScopeKey: string,
      append: boolean,
    ) => {
      if (result === 'unauthenticated') {
        onUnauthenticatedRef.current()
        return
      }
      if (!result) return
      if (result.ok) {
        setState((prev) => {
          if (prev.scopeKey !== targetScopeKey) return prev
          const items = append
            ? mergeTeachersById(prev.items, result.items)
            : result.items
          return {
            scopeKey: targetScopeKey,
            items,
            page: result.page,
            total: result.total,
            totalPages: result.totalPages,
            loading: false,
            loadingMore: false,
            errorMessage: null,
            errorCode: null,
            requestId: result.requestId,
          }
        })
      } else {
        setState((prev) => ({
          ...prev,
          loading: false,
          loadingMore: false,
          errorMessage: result.errorMessage,
          errorCode: result.errorCode,
          requestId: result.requestId,
        }))
      }
    },
    [],
  )

  useEffect(() => {
    mountedRef.current = true
    if (!enabled) {
      controllerRef.current?.abort()
      controllerRef.current = null
      return () => {
        mountedRef.current = false
      }
    }
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    void resolveTeachersPage(
      { page: 1, dormitoryId, activeOnly, searchText: appliedSearch },
      controller.signal,
    ).then((result) => {
      if (!mountedRef.current || controllerRef.current !== controller) return
      applyFetchResult(result, scopeKey, false)
    })
    return () => {
      mountedRef.current = false
      controllerRef.current?.abort()
      controllerRef.current = null
    }
  }, [enabled, scopeKey, dormitoryId, activeOnly, appliedSearch, applyFetchResult])

  const handleLoadMore = () => {
    if (!enabled || state.loading || state.loadingMore) return
    if (state.page >= state.totalPages) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setState((prev) => ({ ...prev, loadingMore: true, errorMessage: null }))
    void resolveTeachersPage(
      {
        page: state.page + 1,
        dormitoryId,
        activeOnly,
        searchText: appliedSearch,
      },
      controller.signal,
    ).then((result) => {
      if (!mountedRef.current || controllerRef.current !== controller) return
      applyFetchResult(result, scopeKey, true)
    })
  }

  const handleRetry = () => {
    if (!enabled) return
    controllerRef.current?.abort()
    const controller = new AbortController()
    controllerRef.current = controller
    setState(createInitialState(scopeKey, true))
    void resolveTeachersPage(
      { page: 1, dormitoryId, activeOnly, searchText: appliedSearch },
      controller.signal,
    ).then((result) => {
      if (!mountedRef.current || controllerRef.current !== controller) return
      applyFetchResult(result, scopeKey, false)
    })
  }

  const handleApplySearch = () => {
    const trimmed = searchDraft.trim()
    if (trimmed === appliedSearch) {
      handleRetry()
      return
    }
    setAppliedSearch(trimmed)
  }

  const handleResetSearch = () => {
    setSearchDraft('')
    setAppliedSearch('')
  }

  const visibleTeachers = useMemo(
    () =>
      excludeTeacherId
        ? state.items.filter((t) => t.id !== excludeTeacherId)
        : state.items,
    [state.items, excludeTeacherId],
  )

  const selectedTeacher = useMemo(() => {
    if (!value) return null
    const inList = visibleTeachers.find((t) => t.id === value)
    if (inList) return inList
    if (selectedCache && selectedCache.id === value) return selectedCache
    return null
  }, [value, visibleTeachers, selectedCache])

  const hasMorePages = state.page < state.totalPages
  const defaultOptionLabel = allowAll ? allLabel : placeholder

  const triggerLabel = useMemo(() => {
    if (!enabled) return placeholder
    if (value) {
      if (selectedTeacher) {
        return !selectedTeacher.active
          ? `${selectedTeacher.name} (Nonaktif)`
          : selectedTeacher.name
      }
      if (selectedLabelFallback) return selectedLabelFallback
      return 'Pengajar terpilih'
    }
    if (state.loading) return 'Memuat daftar pengajar…'
    if (visibleTeachers.length === 0) {
      return allowAll
        ? allLabel
        : appliedSearch
          ? `Tidak ditemukan untuk "${appliedSearch}"`
          : emptyLabel
    }
    return defaultOptionLabel
  }, [
    enabled,
    value,
    selectedTeacher,
    selectedLabelFallback,
    state.loading,
    visibleTeachers.length,
    allowAll,
    allLabel,
    appliedSearch,
    emptyLabel,
    defaultOptionLabel,
    placeholder,
  ])

  const needsFallbackOption =
    Boolean(value) && !visibleTeachers.some((t) => t.id === value)

  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>

      <div className="flex items-center gap-1.5">
        <div className="relative flex-1">
          <Search
            aria-hidden="true"
            size={13}
            className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
          />
          <Input
            type="search"
            aria-label={`Cari ${label}`}
            value={searchDraft}
            onChange={(e) => setSearchDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                e.stopPropagation()
                handleApplySearch()
              }
            }}
            placeholder="Cari nama pengajar…"
            className="h-8 bg-background pl-8 text-xs"
            disabled={disabled || !enabled || state.loading}
          />
        </div>
        <Button
          type="button"
          size="xs"
          variant="outline"
          disabled={disabled || !enabled || state.loading}
          onClick={handleApplySearch}
        >
          Cari
        </Button>
        {(appliedSearch || searchDraft) && (
          <Button
            type="button"
            size="icon-xs"
            variant="ghost"
            aria-label={`Reset pencarian ${label}`}
            disabled={disabled || !enabled || state.loading}
            onClick={handleResetSearch}
          >
            <RotateCcw aria-hidden="true" size={12} />
          </Button>
        )}
      </div>

      <Select
        value={value || EMPTY_SENTINEL}
        onValueChange={(val) => {
          const nextId = !val || val === EMPTY_SENTINEL ? '' : val
          const found =
            visibleTeachers.find((t) => t.id === nextId) ??
            (selectedCache?.id === nextId ? selectedCache : null)
          setSelectedCache(found)
          onChange(nextId, found)
        }}
        disabled={disabled || !enabled || state.loading}
      >
        <SelectTrigger id={id} className="w-full bg-background">
          <SelectValue>{triggerLabel}</SelectValue>
        </SelectTrigger>
        <SelectContent>
          <SelectItem value={EMPTY_SENTINEL}>
            {visibleTeachers.length === 0 && !allowAll
              ? appliedSearch
                ? `Tidak ada hasil untuk "${appliedSearch}"`
                : emptyLabel
              : defaultOptionLabel}
          </SelectItem>
          {needsFallbackOption && (
            <SelectItem value={value}>
              {selectedTeacher?.name ??
                selectedLabelFallback ??
                'Pengajar terpilih'}
            </SelectItem>
          )}
          {visibleTeachers.map((teacher) => (
            <SelectItem key={teacher.id} value={teacher.id}>
              {teacher.name}
              {!teacher.active ? ' (Nonaktif)' : ''}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>

      {enabled && !state.loading && !state.errorMessage && state.total > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-1.5 text-[11px] text-muted-foreground">
          <span>
            Menampilkan {state.items.length} dari {state.total} pengajar
            {appliedSearch ? ` (pencarian "${appliedSearch}")` : ''}
          </span>
          {hasMorePages && (
            <Button
              type="button"
              size="xs"
              variant="link"
              className="h-auto p-0 text-[11px]"
              disabled={disabled || state.loadingMore}
              onClick={handleLoadMore}
            >
              {state.loadingMore ? (
                <>
                  <Loader2
                    aria-hidden="true"
                    size={11}
                    className="animate-spin"
                  />
                  Memuat…
                </>
              ) : (
                `Muat lebih banyak (${state.page}/${state.totalPages})`
              )}
            </Button>
          )}
        </div>
      )}

      {state.errorMessage && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-destructive/30 bg-destructive/5 px-2.5 py-1.5 text-xs text-destructive">
          <span>
            {state.errorMessage}
            {state.errorCode ? ` (${state.errorCode})` : ''}
            {state.requestId ? ` · ID: ${state.requestId}` : ''}
          </span>
          <Button
            type="button"
            size="xs"
            variant="outline"
            onClick={handleRetry}
          >
            <RefreshCw aria-hidden="true" size={11} />
            Coba lagi
          </Button>
        </div>
      )}

      {errorMessage && (
        <p className="text-xs font-medium text-destructive">{errorMessage}</p>
      )}
    </div>
  )
}
