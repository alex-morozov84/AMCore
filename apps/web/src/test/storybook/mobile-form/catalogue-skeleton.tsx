import { Skeleton } from '@/shared/ui/skeleton'

export function CatalogueSkeleton() {
  return (
    <div role="status">
      <span className="sr-only">Loading catalogue…</span>
      <div aria-busy="true" aria-hidden="true" className="divide-y rounded-lg border">
        {[1, 2, 3, 4].map((row) => (
          <div key={row} className="flex min-h-12 items-center justify-between gap-2 px-3 py-2">
            <Skeleton className="h-5 w-28" />
            <Skeleton className="h-4 w-20" />
          </div>
        ))}
      </div>
    </div>
  )
}
