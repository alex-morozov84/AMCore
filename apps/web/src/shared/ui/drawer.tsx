'use client'

import { useCallback, useRef, useState } from 'react'
import { Drawer as DrawerPrimitive } from '@base-ui/react/drawer'
import { XIcon } from 'lucide-react'

import { cn } from '@/shared/lib/utils'

import { useAndroidBackRegistration } from './android-back'
import { AndroidBackPopupRoot, useAndroidBackPopupRoot } from './android-back-popup'
import { Button } from './button'

const {
  Root: Drawer,
  Trigger: DrawerTrigger,
  Title: DrawerTitle,
  Description: DrawerDescription,
  Close: DrawerClose,
} = DrawerPrimitive

type DrawerContentProps = DrawerPrimitive.Popup.Props & {
  open: boolean
  closeLabel: string
  backdropClassName?: string
}

function DrawerContent({
  open,
  closeLabel,
  backdropClassName,
  className,
  children,
  ...props
}: DrawerContentProps) {
  const layer = useAndroidBackPopupRoot(undefined)
  const element = useRef<HTMLDivElement>(null)
  const [mounted, setMounted] = useState(false)
  const attach = useCallback((node: HTMLDivElement | null) => {
    element.current = node
    setMounted(node !== null)
  }, [])
  useAndroidBackRegistration(layer, element, open && mounted)

  return (
    <AndroidBackPopupRoot value={layer}>
      <DrawerPrimitive.Portal>
        <DrawerPrimitive.Backdrop
          forceRender
          data-slot="drawer-backdrop"
          className={cn(
            'fixed inset-0 z-50 bg-black/35 transition-opacity data-ending-style:opacity-0 data-starting-style:opacity-0',
            backdropClassName
          )}
        />
        <DrawerPrimitive.Viewport className="fixed inset-0 z-50 flex items-end justify-center">
          <DrawerPrimitive.Popup
            {...props}
            ref={attach}
            data-slot="drawer-content"
            className={cn(
              'relative max-h-[85dvh] w-full max-w-lg translate-y-(--drawer-swipe-movement-y) overflow-auto rounded-t-xl border bg-popover p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-popover-foreground shadow-lg outline-none transition-transform data-swiping:transition-none data-ending-style:translate-y-full data-starting-style:translate-y-full motion-reduce:transition-none',
              className
            )}
          >
            <div aria-hidden="true" className="mx-auto mb-4 h-6 w-16 touch-none py-2.5">
              <div className="h-full rounded-full bg-muted-foreground" />
            </div>
            <DrawerClose
              aria-label={closeLabel}
              render={<Button variant="ghost" size="icon" className="absolute top-2 right-2" />}
            >
              <XIcon aria-hidden="true" />
            </DrawerClose>
            {children}
          </DrawerPrimitive.Popup>
        </DrawerPrimitive.Viewport>
      </DrawerPrimitive.Portal>
    </AndroidBackPopupRoot>
  )
}

export { Drawer, DrawerClose, DrawerContent, DrawerDescription, DrawerTitle, DrawerTrigger }
