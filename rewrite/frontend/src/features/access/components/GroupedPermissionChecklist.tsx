import {
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Search,
  Square,
} from 'lucide-react'
import { useMemo, useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import type { AccessPermission } from '../api/access'
import { formatPermissionKey } from '../schemas/access-schemas'
import { groupPermissionsByResource } from '../schemas/permission-groups'

export interface GroupedPermissionChecklistProps {
  permissions: AccessPermission[]
  selectedIds: string[]
  disabled?: boolean
  readOnly?: boolean
  onTogglePermission: (permissionId: string) => void
  onChangeSelectedIds: (nextIds: string[]) => void
}

export function GroupedPermissionChecklist({
  permissions,
  selectedIds,
  disabled = false,
  readOnly = false,
  onTogglePermission,
  onChangeSelectedIds,
}: GroupedPermissionChecklistProps) {
  const [search, setSearch] = useState('')
  const [onlySelected, setOnlySelected] = useState(false)
  const [collapsedResources, setCollapsedResources] = useState<
    Record<string, boolean>
  >({})

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])

  const filteredPermissions = useMemo(() => {
    if (!onlySelected) {
      return permissions
    }
    return permissions.filter((perm) => selectedSet.has(perm.id))
  }, [permissions, onlySelected, selectedSet])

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

  const selectAllInGroup = (groupPermissions: AccessPermission[]) => {
    const next = new Set(selectedIds)
    for (const perm of groupPermissions) {
      next.add(perm.id)
    }
    onChangeSelectedIds(Array.from(next))
  }

  const clearAllInGroup = (groupPermissions: AccessPermission[]) => {
    const toRemove = new Set(groupPermissions.map((perm) => perm.id))
    onChangeSelectedIds(selectedIds.filter((id) => !toRemove.has(id)))
  }

  const isInteractive = !disabled && !readOnly

  return (
    <fieldset className="space-y-3">
      <div className="flex flex-col justify-between gap-2.5 lg:flex-row lg:items-center">
        <div className="flex flex-wrap items-center gap-2">
          <legend className="text-sm font-medium text-foreground">
            Permission Role
          </legend>
          <Badge variant={selectedIds.length > 0 ? 'secondary' : 'outline'}>
            {selectedIds.length} / {permissions.length} dipilih
          </Badge>
          {groups.length > 0 && (
            <span className="text-xs text-muted-foreground">
              {groups.length} grup resource
            </span>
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
              aria-label="Saring permission role"
              className="h-8 pl-8 text-xs"
              disabled={disabled}
            />
          </div>

          {permissions.length > 0 && (
            <>
              <Button
                type="button"
                size="xs"
                variant={onlySelected ? 'secondary' : 'outline'}
                onClick={() => setOnlySelected((prev) => !prev)}
                disabled={disabled}
              >
                {onlySelected ? 'Tampilkan Semua' : 'Hanya Dipilih'}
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
        <p className="text-xs text-muted-foreground">
          Tidak ada permission dalam katalog yang dapat dipilih.
        </p>
      ) : groups.length === 0 ? (
        <div className="rounded-xl border border-dashed border-border bg-muted/20 px-4 py-8 text-center text-xs text-muted-foreground">
          Tidak ada permission yang cocok dengan saringan saat ini.
        </div>
      ) : (
        <div className="max-h-[28rem] space-y-2.5 overflow-y-auto rounded-xl border border-border/80 bg-muted/15 p-3">
          {groups.map((group) => {
            const isCollapsed = Boolean(collapsedResources[group.resource])
            const selectedCount = group.permissions.filter((perm) =>
              selectedSet.has(perm.id),
            ).length
            const allGroupSelected =
              group.permissions.length > 0 &&
              selectedCount === group.permissions.length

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

                  <div className="flex items-center gap-2">
                    <Badge
                      variant={selectedCount > 0 ? 'secondary' : 'outline'}
                      className="h-5 px-1.5 text-[10px]"
                    >
                      {selectedCount}/{group.permissions.length} dipilih
                    </Badge>
                    {isInteractive && (
                      <Button
                        type="button"
                        size="xs"
                        variant="ghost"
                        className="h-6 px-2 text-[11px]"
                        onClick={() =>
                          allGroupSelected
                            ? clearAllInGroup(group.permissions)
                            : selectAllInGroup(group.permissions)
                        }
                      >
                        {allGroupSelected ? (
                          <>
                            <Square aria-hidden="true" size={12} />
                            Kosongkan
                          </>
                        ) : (
                          <>
                            <CheckSquare aria-hidden="true" size={12} />
                            Pilih Semua
                          </>
                        )}
                      </Button>
                    )}
                  </div>
                </div>

                {!isCollapsed && (
                  <div className="grid gap-1.5 border-t border-border/60 p-2.5 sm:grid-cols-2 lg:grid-cols-3">
                    {group.permissions.map((perm) => {
                      const key = formatPermissionKey(
                        perm.resource,
                        perm.action,
                      )
                      const checked = selectedSet.has(perm.id)
                      return (
                        <div
                          key={perm.id}
                          className={`flex items-center gap-2 rounded-md border px-2.5 py-2 text-xs transition-colors ${
                            checked
                              ? 'border-primary/40 bg-primary/5 text-foreground'
                              : 'border-border/70 bg-background/70 text-foreground hover:bg-muted/45'
                          } ${!isInteractive ? 'cursor-default opacity-80' : ''}`}
                        >
                          <Checkbox
                            id={`perm-check-${perm.id}`}
                            className="shrink-0"
                            checked={checked}
                            onCheckedChange={() => onTogglePermission(perm.id)}
                            disabled={!isInteractive}
                          />
                          <label
                            htmlFor={`perm-check-${perm.id}`}
                            className={`truncate font-mono font-medium ${isInteractive ? 'cursor-pointer' : 'cursor-default'}`}
                          >
                            {key}
                          </label>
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
