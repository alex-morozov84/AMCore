import { lazy, Suspense, useState } from 'react'
import { delay, http, HttpResponse } from 'msw'

import { Button } from '@/shared/ui/button'
import { Disclosure } from '@/shared/ui/disclosure'

import { CatalogueSkeleton } from './catalogue-skeleton'
import { CollectionPicker } from './collection-picker'

const Results = lazy(() => import('./catalogue-results'))
const items = [
  { title: 'Field guide', collection: 'Documents' },
  { title: 'Project notes', collection: 'Documents' },
  { title: 'Weekly summary', collection: 'Reports' },
  { title: 'Annual review', collection: 'Reports' },
]
const collections = [...new Set(items.map((item) => item.collection))]

export function mockCatalogue() {
  let failOnce = true
  return [
    http.get('/__storybook/collections', async ({ request }) => {
      const term = new URL(request.url).searchParams.get('q')?.toLowerCase() ?? ''
      await delay(term === 'slow' ? 2000 : 650)
      if (term === 'retry' && failOnce) {
        failOnce = false
        return new HttpResponse(null, { status: 503 })
      }
      return HttpResponse.json(
        term === 'retry'
          ? collections
          : collections.filter((name) =>
              items.some(
                (item) =>
                  item.collection === name && (name + ' ' + item.title).toLowerCase().includes(term)
              )
            )
      )
    }),
    http.get('/__storybook/catalogue', async ({ request }) => {
      const params = new URL(request.url).searchParams
      const term = params.get('q')?.toLowerCase() ?? ''
      const filter = params.get('collection')
      await delay(850)
      return HttpResponse.json(
        params.has('empty')
          ? []
          : items.filter(
              (item) =>
                (!filter || item.collection === filter) && item.title.toLowerCase().includes(term)
            )
      )
    }),
  ]
}

export function Catalogue({ query, mode }: { query: string; mode: 'local' | 'server' | 'empty' }) {
  const [collection, select] = useState<string | null>(null)
  return (
    <section aria-label="Catalogue" className="space-y-3">
      <Disclosure animated label="More filters">
        <CollectionPicker
          items={mode === 'empty' ? [] : collections}
          server={mode === 'server'}
          value={collection}
          select={select}
        />
      </Disclosure>
      <div className="flex items-center justify-between gap-2 text-sm">
        {collection ?? 'All collections'}
        <Button variant="outline" disabled={!collection} onClick={() => select(null)}>
          Reset filter
        </Button>
      </div>
      <Suspense fallback={<CatalogueSkeleton />}>
        <Results search={query.trim()} collection={collection} empty={mode === 'empty'} />
      </Suspense>
    </section>
  )
}
