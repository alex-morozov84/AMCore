import { useEffect, useState } from 'react'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { Plus } from 'lucide-react'
import { delay, http, HttpResponse } from 'msw'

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

import { type Settings, SettingsForm, settingsPath } from './settings-form'
import { verifySettings } from './settings-scenario'

function MobileForm() {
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
