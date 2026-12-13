import type { ComponentProps, ReactNode } from 'react'
import { ChevronDownIcon } from 'lucide-react'

import { cn } from '@/shared/lib/utils'

import styles from './disclosure.module.css'

/** Native disclosure: callers own localized labels, content and optional open state. */
export function Disclosure({
  label,
  children,
  className,
  contentClassName,
  animated = false,
  ...props
}: ComponentProps<'details'> & {
  label: ReactNode
  animated?: boolean
  contentClassName?: string
}) {
  return (
    <details
      {...props}
      className={cn(
        'text-sm [&[open]>summary>svg]:rotate-180',
        animated && styles.animated,
        className
      )}
    >
      <summary className="flex min-h-6 min-w-6 cursor-pointer list-none items-center gap-2 rounded-sm font-medium text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
        <ChevronDownIcon
          aria-hidden="true"
          className="size-4 shrink-0 motion-safe:transition-transform"
        />
        {label}
      </summary>
      <div className={cn('mt-3', contentClassName)}>{children}</div>
    </details>
  )
}
