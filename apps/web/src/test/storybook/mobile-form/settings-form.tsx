import { type FormEvent, useRef, useState } from 'react'

import { Button } from '@/shared/ui/button'
import { DialogClose } from '@/shared/ui/dialog'
import { InlineSettingField } from '@/shared/ui/inline-setting-field'
import { Input } from '@/shared/ui/input'
import { Label } from '@/shared/ui/label'
import { toast } from '@/shared/ui/toast'

import { FilterDrawer } from './filter-drawer'

export const settingsPath = '/__storybook/mobile-form/settings'
export type Settings = { interval: string; filter: string }

export function SettingsForm({
  saved,
  onSaved,
}: {
  saved: Settings
  onSaved: (settings: Settings) => void
}) {
  const [draft, setDraft] = useState(saved)
  const [error, setError] = useState<'interval' | 'request'>()
  const [saving, setSaving] = useState(false)
  const pending = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  const changed = draft.interval !== saved.interval || draft.filter !== saved.filter

  function reset() {
    setDraft(saved)
    setError(undefined)
    input.current?.focus()
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending.current || !changed) return
    pending.current = true
    setSaving(true)
    setError(undefined)
    try {
      const response = await fetch(settingsPath, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(draft),
      })
      if (response.status === 422) {
        setError('interval')
      } else if (response.ok) {
        const confirmed: Settings = await response.json()
        input.current?.focus()
        setDraft(confirmed)
        onSaved(confirmed)
        toast.add({ title: 'Settings saved', type: 'success' })
      } else {
        setError('request')
      }
    } catch {
      setError('request')
    } finally {
      pending.current = false
      setSaving(false)
    }
  }

  return (
    <form className="space-y-4" onSubmit={(event) => void save(event)}>
      <Label htmlFor="mobile-interval">Refresh interval (seconds)</Label>
      <InlineSettingField
        prefix="Every"
        suffix="seconds"
        help="The saved interval applies to the next scheduled refresh."
        changed={changed}
        saving={saving}
        disabled={saving}
        cancelDisabled={saving}
        saveLabel="Save settings"
        savingLabel="Saving settings"
        cancelLabel="Reset edits"
        onCancel={reset}
      >
        <Input
          id="mobile-interval"
          ref={input}
          readOnly={saving}
          inputMode="numeric"
          aria-invalid={error === 'interval'}
          aria-describedby={error === 'interval' ? 'mobile-interval-error' : undefined}
          className="w-24"
          value={draft.interval}
          onChange={(event) => {
            setDraft({ ...draft, interval: event.target.value })
            setError(undefined)
          }}
        />
      </InlineSettingField>
      {error === 'interval' && (
        <p id="mobile-interval-error" role="alert" className="text-destructive">
          Enter a whole number from 30 to 3600.
        </p>
      )}
      <FilterDrawer
        filter={draft.filter}
        disabled={saving}
        onSelect={(filter) => setDraft({ ...draft, filter })}
      />
      {error === 'request' && <p role="alert">Could not save your settings. Try again.</p>}
      <DialogClose render={<Button disabled={saving} variant="outline" />}>
        Close editor
      </DialogClose>
    </form>
  )
}
