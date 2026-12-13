import { ConsoleFilterPanel } from '@/shared/ui/console-detail/ConsoleFilterPanel'
import { Skeleton } from '@/shared/ui/skeleton'

import { UsersResultsSkeleton } from './UsersResultsSkeleton'

export function UsersPageSkeleton() {
  return (
    <section className="flex flex-col gap-4">
      <Skeleton aria-hidden="true" className="h-9 w-28" />
      <ConsoleFilterPanel aria-hidden="true">
        <Skeleton className="h-(--form-control-size) w-full" />
      </ConsoleFilterPanel>
      <UsersResultsSkeleton />
    </section>
  )
}
