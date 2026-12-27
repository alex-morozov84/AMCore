import {
  DropdownMenuGroup,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '@/shared/ui/dropdown-menu'

export const accountActionClass: string | undefined = undefined

export function AccountIdentity({ name, email }: { name?: string | null; email: string }) {
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel className="flex flex-col gap-0.5">
          <span className="truncate text-sm font-medium text-foreground">{name || email}</span>
          {name && <span className="truncate">{email}</span>}
        </DropdownMenuLabel>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
    </>
  )
}
