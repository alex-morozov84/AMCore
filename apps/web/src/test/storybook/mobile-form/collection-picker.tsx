import { useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'

import { useDebouncedDraft } from '@/shared/lib/use-debounced-draft'
import { Button } from '@/shared/ui/button'
import {
  Combobox,
  ComboboxContent,
  ComboboxEmpty,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  ComboboxTrigger,
} from '@/shared/ui/combobox'

type Props = {
  items: string[]
  server: boolean
  value: string | null
  select: (value: string | null) => void
}

export function CollectionPicker({ items, server, value, select }: Props) {
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  const [term, setTerm] = useState('')
  const draft = useDebouncedDraft({
    authoritativeValue: term,
    delayMs: 300,
    normalize: (text) => text.trim(),
    onCommit: setTerm,
  })
  const remote = useQuery({
    queryKey: ['collections', term],
    enabled: server && open,
    retry: false,
    queryFn: async ({ signal }): Promise<string[]> => {
      const response = await fetch('/__storybook/collections?q=' + encodeURIComponent(term), {
        signal,
      })
      if (!response.ok) throw new Error('Collections unavailable')
      return response.json()
    },
  })
  const waiting = server && (draft.value.trim() !== term || remote.isFetching || remote.isPaused)
  const failed = server && !waiting && remote.isError
  const options = server ? (!waiting && remote.isSuccess ? remote.data : []) : items
  const hasSource = server ? Boolean(term) : items.length > 0
  const empty = hasSource ? 'No matches' : 'No collections'
  const label = value ? `Collection: ${value}` : 'Choose a collection'
  return (
    <Combobox
      items={options}
      value={value}
      onValueChange={select}
      open={open}
      onOpenChange={setOpen}
      {...(server && { filter: null, inputValue: draft.value })}
      onInputValueChange={(text, details) => {
        if (server && details.reason === 'input-change') draft.setValue(text)
      }}
    >
      <ComboboxTrigger aria-label={label} className="w-full">
        {value ?? 'Choose a collection'}
      </ComboboxTrigger>
      <ComboboxContent aria-label="Choose a collection">
        <ComboboxInput
          ref={input}
          aria-label="Search collections"
          placeholder="Search collections"
        />
        <ComboboxEmpty>
          {server && remote.isPaused && draft.value.trim() === term
            ? 'Waiting for a connection…'
            : waiting
              ? 'Loading collections…'
              : failed || (server && !remote.isSuccess)
                ? null
                : empty}
        </ComboboxEmpty>
        {failed && (
          <>
            <p role="alert">Could not load collections.</p>
            <Button
              type="button"
              onClick={() => {
                input.current?.focus()
                void remote.refetch()
              }}
            >
              Try again
            </Button>
          </>
        )}
        <ComboboxList aria-label="Collections">
          {(item: string) => (
            <ComboboxItem key={item} value={item}>
              {item}
            </ComboboxItem>
          )}
        </ComboboxList>
      </ComboboxContent>
    </Combobox>
  )
}
