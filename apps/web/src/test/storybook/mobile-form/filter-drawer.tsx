import { useRef, useState } from 'react'

import { Button } from '@/shared/ui/button'
import {
  Drawer,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from '@/shared/ui/drawer'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@/shared/ui/dropdown-menu'

const filters = ['All items', 'Available items']

export function FilterDrawer({
  filter,
  disabled,
  onSelect,
}: {
  filter: string
  disabled: boolean
  onSelect: (filter: string) => void
}) {
  const trigger = useRef<HTMLButtonElement>(null)
  const [open, setOpen] = useState(false)
  const [reversed, setReversed] = useState(false)
  return (
    <Drawer open={open} onOpenChange={setOpen}>
      <DrawerTrigger ref={trigger} render={<Button disabled={disabled} variant="outline" />}>
        Choose filter: {filter}
      </DrawerTrigger>
      <DrawerContent open={open} closeLabel="Close filter" finalFocus={trigger}>
        <DrawerTitle className="text-base font-medium">Choose a filter</DrawerTitle>
        <DrawerDescription className="mb-4 text-sm text-muted-foreground">
          Your choice applies when you save the settings.
        </DrawerDescription>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="outline" />}>
            Sort filters
          </DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem onClick={() => setReversed(false)}>Default order</DropdownMenuItem>
            <DropdownMenuItem onClick={() => setReversed(true)}>Reverse order</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <div className="mt-4 flex flex-wrap gap-2">
          {(reversed ? [...filters].reverse() : filters).map((option) => (
            <DrawerClose
              key={option}
              render={<Button variant={filter === option ? 'selection' : 'outline'} />}
              onClick={() => onSelect(option)}
            >
              {option}
            </DrawerClose>
          ))}
        </div>
      </DrawerContent>
    </Drawer>
  )
}
