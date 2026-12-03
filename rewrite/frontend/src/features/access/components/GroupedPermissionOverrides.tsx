import {
  ChevronDown,
  ChevronRight,
  RotateCcw,
  Search,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import type { AccessPermission } from '../api/access'
import { formatPermissionKey } from '../schemas/access-schemas'
import {
  groupPermissionsByResource,
  type OverrideChoice,
} from '../schemas/permission-groups'

const OVERRIDE_CHOICE_LABELS: Record<OverrideChoice, string> = {
  inherit: 'Ikuti Role',
  allow: 'Izinkan (Grant)',
  deny: 'Tolak (Deny)',
}

export interface GroupedPermissionOverridesProps {
  permissions: AccessPermission[]
  overrideMap: Record<string, OverrideChoice>
  disabled?: boolean
  searchAriaLabel?: string
  emptyMessage?: string
  onChangeChoice: (permissionId: string, choice: OverrideChoice) => void
  onResetGroup: (permissionIds: string[]) => void
}

export function GroupedPermissionOverrides({
  permissions,
  overrideMap,
  disabled = false,
  searchAriaLabel = 'Saring permission override',
  emptyMessage = 'Tidak ada permission dalam katalog yang dapat diatur.',
  onChangeChoice,
  onResetGroup,
}: GroupedPermissionOverridesProps) {
  const [search, setSearch] = useState('')
  const [onlyOverridden, setOnlyOverridden] = useState(false)
  const [collapsedResources, setCollapsedResources] = useState<
    Record<string, boolean>
  >({})

  const totals = useMemo(() => {
    let allow = 0
    let deny = 0
    for (const choice of Object.values(overrideMap)) {
      if (choice === 'allow') {
        allow += 1
      } else if (choice === 'deny') {
        deny += 1
      }
    }
    return { allow, deny, total: allow + deny }
  }, [overrideMap])

  const filteredPermissions = useMemo(() => {
    if (!onlyOverridden) {
      return permissions
    }
    return permissions.filter((perm) => {
      const choice = overrideMap[perm.id]
      return choice === 'allow' || choice === 'deny'
    })
  }, [permissions, onlyOverridden, overrideMap])

  const groups = useMemo(
    () => groupPermissionsByResource(filteredPermissions, search),
    [filteredPermissions, search],
  )

  const allExpanded = useMemo(
    () => groups.every((group) => !collapsedResources[group.resource]),
    [groups, collapsedResources],
  )

  const toggleGroupCollapsed = (resource: string) => {
    setCollapsedResources((prev) => ({
      ...prev,
      [resource]: !prev[resource],
    }))
  }

  const toggleExpandAll = () => {
    if (allExpanded) {
      const next: Record<string, boolean> = {}
      for (const group of groups) {
        next[group.resource] = true
      }
      setCollapsedResources(next)
      return
    }
    setCollapsedResources({})
  }

  return (
    <fieldset className="space-y-3">
      <div className="flex flex-col justify-between gap-2.5 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <legend className="text-sm font-medium text-foreground">
            Override Permission Langsung
          </legend>
          <Badge variant={totals.total > 0 ? 'secondary' : 'outline'}>
            {totals.total} diatur
          </Badge>
          {totals.allow > 0 && (
            <Badge
              variant="outline"
              className="border-primary/40 bg-primary/10 text-primary"
            >
              {totals.allow} Izinkan
            </Badge>
          )}
          {totals.deny > 0 && (
            <Badge variant="destructive">{totals.deny} Tolak</Badge>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 sm:w-64 sm:flex-none">
            <Search
              aria-hidden="true"
              size={14}
              className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari resource atau aksi…"
              aria-label={searchAriaLabel}
              className="h-8 pl-8 text-xs"
              disabled={disabled}
            />
          </div>

          {permissions.length > 0 && (
            <>
              <Button
                type="button"
                size="xs"
                variant={onlyOverridden ? 'secondary' : 'outline'}
                onClick={() => setOnlyOverridden((prev) => !prev)}
                disabled={disabled}
              >
                {onlyOverridden ? 'Tampilkan Semua' : 'Hanya Diatur'}
              </Button>
              {groups.length > 1 && (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  onClick={toggleExpandAll}
                  disabled={disabled}
                >
                  {allExpanded ? 'Tutup Semua' : 'Buka Semua'}
                </Button>
              )}
            </>
          )}
        </div>
      </div>

      {permissions.length === 0 ? (
        <p className="text-xs text-muted-foreground">{emptyMessage}</p>
      ) : groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center text-xs text-muted-foreground">
          {onlyOverridden
            ? 'Belum ada override permission yang diatur.'
            : 'Tidak ada permission yang cocok dengan saringan saat ini.'}
        </div>
      ) : (
        <div className="max-h-[28rem] space-y-2.5 overflow-y-auto rounded-xl border border-border/80 bg-muted/15 p-3">
          {groups.map((group) => {
            const isCollapsed = Boolean(collapsedResources[group.resource])
            let allowCount = 0
            let denyCount = 0
            for (const perm of group.permissions) {
              const choice = overrideMap[perm.id]
              if (choice === 'allow') {
                allowCount += 1
              } else if (choice === 'deny') {
                denyCount += 1
              }
            }
            const activeInGroup = allowCount + denyCount

            return (
              <div
                key={group.resource}
                className="overflow-hidden rounded-lg border border-border/80 bg-card shadow-2xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 bg-muted/35 px-3 py-2">
                  <button
                    type="button"
                    aria-expanded={!isCollapsed}
                    onClick={() => toggleGroupCollapsed(group.resource)}
                    className="flex min-w-0 flex-1 items-center gap-2 text-left text-xs font-semibold text-foreground outline-none focus-visible:underline"
                  >
                    {isCollapsed ? (
                      <ChevronRight
                        aria-hidden="true"
                        size={14}
                        className="shrink-0 text-muted-foreground"
                      />
                    ) : (
                      <ChevronDown
                        aria-hidden="true"
                        size={14}
                        className="shrink-0 text-muted-foreground"
                      />
                    )}
                    <span className="truncate">{group.label}</span>
                    <Badge
                      variant="outline"
                      className="h-4.5 px-1.5 font-mono text-[10px] font-normal"
                    >
                      {group.resource}
                    </Badge>
                  </button>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {activeInGroup === 0 ? (
                      <span className="text-[11px] text-muted-foreground">
                        {group.permissions.length} item · Ikuti Role
                      </span>
                    ) : (
                      <>
                        {allowCount > 0 && (
                          <Badge
                            variant="outline"
                            className="h-5 border-primary/40 bg-primary/10 px-1.5 text-[10px] text-primary"
                          >
                            {allowCount} Izinkan
                          </Badge>
                        )}
                        {denyCount > 0 && (
                          <Badge
                            variant="destructive"
                            className="h-5 px-1.5 text-[10px]"
                          >
                            {denyCount} Tolak
                          </Badge>
                        )}
                        {!disabled && (
                          <Button
                            type="button"
                            size="xs"
                            variant="ghost"
                            className="h-6 px-2 text-[11px]"
                            onClick={() =>
                              onResetGroup(
                                group.permissions.map((perm) => perm.id),
                              )
                            }
                          >
                            <RotateCcw aria-hidden="true" size={11} />
                            Reset Grup
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>

                {!isCollapsed && (
                  <div className="grid gap-1.5 border-t border-border/60 p-2.5 lg:grid-cols-2">
                    {group.permissions.map((perm) => {
                      const key = formatPermissionKey(
                        perm.resource,
                        perm.action,
                      )
                      const choice = overrideMap[perm.id] ?? 'inherit'
                      const rowTone =
                        choice === 'allow'
                          ? 'border-primary/40 bg-primary/5'
                          : choice === 'deny'
                            ? 'border-destructive/40 bg-destructive/5'
                            : 'border-border/70 bg-background/70'

                      return (
                        <div
                          key={perm.id}
                          className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-2 transition-colors ${rowTone}`}
                        >
                          <span className="min-w-0 truncate font-mono text-xs font-medium text-foreground">
                            {key}
                          </span>
                          <Select
                            value={choice}
                            onValueChange={(value) => {
                              if (
                                value === 'inherit' ||
                                value === 'allow' ||
                                value === 'deny'
                              ) {
                                onChangeChoice(perm.id, value)
                              }
                            }}
                            disabled={disabled}
                          >
                            <SelectTrigger
                              size="sm"
                              aria-label={`Override ${key}`}
                              className="w-[148px] shrink-0 bg-background text-xs"
                            >
                              <SelectValue>
                                {OVERRIDE_CHOICE_LABELS[choice]}
                              </SelectValue>
                            </SelectTrigger>
                            <SelectContent align="end">
                              <SelectItem value="inherit">Ikuti Role</SelectItem>
                              <SelectItem value="allow">
                                Izinkan (Grant)
                              </SelectItem>
                              <SelectItem value="deny">Tolak (Deny)</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>
                      )
                    })}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      )}
    </fieldset>
  )
}
