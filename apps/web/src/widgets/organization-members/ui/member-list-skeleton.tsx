import { Card, CardContent } from '@/shared/ui/card'
import { DataTableSurface } from '@/shared/ui/data-table-surface'
import { Skeleton } from '@/shared/ui/skeleton'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/shared/ui/table'

export function MemberListSkeleton() {
  return (
    <div inert aria-hidden="true" className="space-y-4">
      <Skeleton className="h-5 w-28" />
      <DataTableSurface className="hidden md:block">
        <Table>
          <TableHeader>
            <TableRow>
              {['w-24', 'w-16', 'w-20', 'w-8'].map((width) => (
                <TableHead key={width}>
                  <Skeleton className={`h-4 ${width}`} />
                </TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {[0, 1, 2, 3, 4].map((row) => (
              <TableRow key={row} className="border-line-soft">
                <TableCell>
                  <Skeleton className="h-10 w-32" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-6 w-20" />
                </TableCell>
                <TableCell>
                  <Skeleton className="h-5 w-24" />
                </TableCell>
                <TableCell>
                  <Skeleton className="size-8" />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </DataTableSurface>
      <div className="space-y-3 md:hidden">
        {[0, 1, 2].map((row) => (
          <Card key={row}>
            <CardContent className="space-y-3">
              <Skeleton className="h-10 w-2/3" />
              <Skeleton className="h-6" />
              <Skeleton className="h-5 w-24" />
              <Skeleton className="size-8" />
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  )
}
