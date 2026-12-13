import { useQuery } from '@tanstack/react-query'

import { Button } from '@/shared/ui/button'

import { CatalogueSkeleton } from './catalogue-skeleton'

type Filters = { search: string; collection: string | null; empty: boolean }

export default function Results(filters: Filters) {
  const results = useQuery({
    queryKey: ['catalogue', filters],
    queryFn: async ({ signal }): Promise<{ title: string; collection: string }[]> => {
      const params = new URLSearchParams({ q: filters.search })
      if (filters.collection) params.set('collection', filters.collection)
      if (filters.empty) params.set('empty', 'true')
      const response = await fetch(`/__storybook/catalogue?${params}`, { signal })
      if (!response.ok) throw new Error('Catalogue unavailable')
      return response.json()
    },
    retry: false,
  })
  if (results.isPaused && !results.data) return <p role="status">Waiting for a connection…</p>
  if (results.isPending) return <CatalogueSkeleton />
  if (results.isError)
    return <Button onClick={() => void results.refetch()}>Retry loading catalogue</Button>
  if (!results.data.length)
    return <p role="status">{filters.empty ? 'Catalogue is empty' : 'No matching items'}</p>
  return (
    <ul className="divide-y rounded-lg border">
      {results.data.map((item) => (
        <li key={item.title} className="flex min-h-12 items-center justify-between gap-2 px-3 py-2">
          <span>{item.title}</span>
          <span className="text-sm text-muted-foreground">{item.collection}</span>
        </li>
      ))}
    </ul>
  )
}
