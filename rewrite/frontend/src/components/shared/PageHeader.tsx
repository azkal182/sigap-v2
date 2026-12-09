import * as React from 'react'
import { ArrowLeft } from 'lucide-react'
import { Link } from 'react-router'
import {
  Breadcrumb,
  BreadcrumbItem,
  BreadcrumbList,
  BreadcrumbPage,
  BreadcrumbSeparator,
} from '@/components/ui/breadcrumb'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export interface PageBreadcrumbItem {
  label: string
  to?: string
}

export interface PageHeaderProps {
  eyebrow?: string
  title: string
  description?: string
  backTo?: string
  backLabel?: string
  breadcrumbs?: PageBreadcrumbItem[]
  actions?: React.ReactNode
  className?: string
}

export function PageHeader({
  eyebrow,
  title,
  description,
  backTo,
  backLabel = 'Kembali',
  breadcrumbs,
  actions,
  className,
}: PageHeaderProps) {
  return (
    <div
      className={cn(
        'flex flex-col gap-3 border-b border-border/70 pb-4',
        className,
      )}
    >
      {(breadcrumbs?.length || backTo) && (
        <div className="flex flex-wrap items-center gap-2">
          {backTo && (
            <Link
              to={backTo}
              className={cn(
                buttonVariants({ variant: 'ghost', size: 'sm' }),
                '-ml-2 h-7 px-2 text-xs text-muted-foreground hover:text-foreground',
              )}
            >
              <ArrowLeft aria-hidden="true" className="size-3.5" />
              <span>{backLabel}</span>
            </Link>
          )}
          {breadcrumbs && breadcrumbs.length > 0 && (
            <Breadcrumb>
              <BreadcrumbList>
                {breadcrumbs.map((crumb, idx) => {
                  const isLast = idx === breadcrumbs.length - 1
                  return (
                    <React.Fragment key={`${crumb.label}-${idx}`}>
                      <BreadcrumbItem>
                        {!isLast && crumb.to ? (
                          <Link
                            to={crumb.to}
                            className="transition-colors hover:text-foreground"
                          >
                            {crumb.label}
                          </Link>
                        ) : (
                          <BreadcrumbPage>{crumb.label}</BreadcrumbPage>
                        )}
                      </BreadcrumbItem>
                      {!isLast && <BreadcrumbSeparator />}
                    </React.Fragment>
                  )
                })}
              </BreadcrumbList>
            </Breadcrumb>
          )}
        </div>
      )}

      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
        <div className="min-w-0">
          {eyebrow && (
            <p className="text-xs font-semibold tracking-wider text-primary uppercase">
              {eyebrow}
            </p>
          )}
          <h1 className="mt-0.5 text-2xl font-semibold tracking-tight text-foreground">
            {title}
          </h1>
          {description && (
            <p className="mt-1 text-sm text-muted-foreground">{description}</p>
          )}
        </div>
        {actions && (
          <div className="flex flex-wrap items-center gap-2">{actions}</div>
        )}
      </div>
    </div>
  )
}
