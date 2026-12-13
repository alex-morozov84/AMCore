import { useEffect, useState } from 'react'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { Plus } from 'lucide-react'
import { delay, http, HttpResponse } from 'msw'
import { expect, userEvent, within } from 'storybook/test'

import { applyTheme, type ResolvedTheme } from '@/shared/lib/theme'
import { Button } from '@/shared/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  DialogTrigger,
} from '@/shared/ui/dialog'
import { SearchField } from '@/shared/ui/search-field'
import { Toaster } from '@/shared/ui/toast'

import { Catalogue, mockCatalogue } from './catalogue'
import { type Settings, SettingsForm, settingsPath } from './settings-form'
import { verifySettings } from './settings-scenario'

function MobileForm({ searchMode }: { searchMode?: 'local' | 'server' | 'empty' }) {
  const [query, setQuery] = useState('')
  const [saved, setSaved] = useState<Settings>({ interval: '60', filter: 'All items' })
  const [chartSelected, setChartSelected] = useState(false)
  const [theme, setTheme] = useState<ResolvedTheme>('light')

  useEffect(() => {
    const original = document.documentElement.classList.contains('dark') ? 'dark' : 'light'
    applyTheme('light')
    return () => applyTheme(original)
  }, [])

  function chooseTheme(mode: ResolvedTheme) {
    applyTheme(mode)
    setTheme(mode)
  }

  return (
    <main className="mx-auto max-w-xl space-y-4 p-4">
      <h1 className="text-lg font-medium">Catalogue settings</h1>
      <Dialog>
        <div className="flex items-center gap-2">
          <SearchField
            id="mobile-catalogue-search"
            name="query"
            value={query}
            onValueChange={setQuery}
            onClear={() => setQuery('')}
            label="Search catalogue"
            placeholder="Search catalogue"
            clearLabel="Clear search"
            className="min-w-0"
          />
          <DialogTrigger aria-label="Open catalogue settings" render={<Button size="icon" />}>
            <Plus aria-hidden="true" />
          </DialogTrigger>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <DialogTrigger render={<Button />}>Edit settings</DialogTrigger>
          <Button
            aria-label="Refresh activity"
            aria-pressed={chartSelected}
            variant={chartSelected ? 'selection' : 'outline'}
            className="h-16 w-24 p-0"
            onClick={() => setChartSelected(!chartSelected)}
          >
            <svg aria-hidden="true" viewBox="0 0 96 64" className="size-full fill-current">
              <path d="M18 54V38h12v16zm25 0V24h12v30zm25 0V10h12v44z" />
            </svg>
          </Button>
        </div>
        <DialogContent closeLabel="Close settings">
          <DialogTitle>Catalogue settings</DialogTitle>
          <DialogDescription>Set the filter and the next refresh interval.</DialogDescription>
          <SettingsForm saved={saved} onSaved={setSaved} />
        </DialogContent>
      </Dialog>
      {searchMode && <Catalogue query={query} mode={searchMode} />}
      <div role="group" aria-label="Theme" className="flex flex-wrap gap-2">
        {(['light', 'dark'] as const).map((mode) => (
          <Button
            key={mode}
            variant={theme === mode ? 'selection' : 'outline'}
            aria-pressed={theme === mode}
            onClick={() => chooseTheme(mode)}
          >
            {mode === 'light' ? 'Light' : 'Dark'}
          </Button>
        ))}
      </div>
      <Toaster closeLabel="Dismiss notification" />
    </main>
  )
}

const meta = {
  title: 'Examples/Mobile form',
  component: MobileForm,
} satisfies Meta<typeof MobileForm>

export default meta
type Story = StoryObj<typeof meta>

function mockSave(failFirst = false) {
  return http.put(settingsPath, async ({ request }) => {
    const settings = (await request.json()) as Settings
    const interval = Number(settings.interval)
    await delay(350)
    if (!Number.isInteger(interval) || interval < 30 || interval > 3600) {
      return new HttpResponse(null, { status: 422 })
    }
    if (failFirst) {
      failFirst = false
      return new HttpResponse(null, { status: 503 })
    }
    return HttpResponse.json(settings)
  })
}

export const CatalogueSettings: Story = {
  beforeEach({ msw }) {
    msw.use(mockSave())
  },
}

export const SaveAndRetry: Story = {
  beforeEach({ msw }) {
    msw.use(mockSave(true))
  },
  play: ({ canvasElement }) => verifySettings(canvasElement),
}

export const CatalogueSearch: Story = {
  args: { searchMode: 'local' },
  beforeEach({ msw }) {
    msw.use(mockSave(), ...mockCatalogue())
  },
}

export const ServerSearch: Story = {
  ...CatalogueSearch,
  args: { searchMode: 'server' },
}

export const EmptyCatalogue: Story = {
  ...CatalogueSearch,
  args: { searchMode: 'empty' },
}

export const SearchAndRetry: Story = {
  ...ServerSearch,
  async play({ canvasElement }) {
    const page = within(canvasElement.ownerDocument.body)
    const summary = page.getByText('More filters')
    await userEvent.click(summary)
    await userEvent.click(page.getByText('Choose a collection'))
    const search = await page.findByLabelText('Search collections')
    await userEvent.type(search, 'retry')
    await userEvent.click(await page.findByText('Try again', {}, { timeout: 4000 }))
    await page.findByRole('option', { name: 'Reports' }, { timeout: 4000 })
    await expect(search).toHaveFocus()
    await userEvent.clear(search)
    await userEvent.type(search, 'weekly')
    await expect(page.getByText('Loading collections…')).toBeVisible()
    await expect(page.queryByText('No matches')).toBeNull()
    await userEvent.click(await page.findByRole('option', { name: 'Reports' }, { timeout: 4000 }))
    await userEvent.click(summary)
    await userEvent.click(summary)
    await expect(page.getByLabelText('Collection: Reports')).toBeVisible()
  },
}
