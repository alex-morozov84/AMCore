'use client'

import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffectEvent,
  useLayoutEffect,
  useRef,
} from 'react'
import { flushSync } from 'react-dom'

type CloseWatcher = EventTarget & { destroy(): void }
type CloseLayer = () => void

const CloseScope = createContext<((close: CloseLayer) => (() => void) | undefined) | null>(null)

/** Share one system close listener across the explicitly enrolled layers of a journey. */
export function AndroidCloseScope({ children }: { children: ReactNode }) {
  const layers = useRef(new Set<CloseLayer>())
  const watcher = useRef<CloseWatcher | null>(null)
  const register = useCallback((close: CloseLayer) => {
    const { CloseWatcher } = window as Window & { CloseWatcher?: new () => CloseWatcher }
    if (!CloseWatcher || !/Android/i.test(navigator.userAgent)) return

    const arm = () => {
      if (watcher.current || !layers.current.size) return
      const current = new CloseWatcher()
      watcher.current = current
      current.addEventListener(
        'close',
        () => {
          if (watcher.current !== current) return
          watcher.current = null
          // Commit the new top layer before the next system close request.
          flushSync(() => [...layers.current].at(-1)?.())
          arm()
        },
        { once: true }
      )
    }

    layers.current.add(close)
    arm()
    return () => {
      layers.current.delete(close)
      if (layers.current.size) return
      watcher.current?.destroy()
      watcher.current = null
    }
  }, [])

  return <CloseScope value={register}>{children}</CloseScope>
}

export function useAndroidCloseLayer(open: boolean, close: CloseLayer) {
  const register = useContext(CloseScope)
  const onClose = useEffectEvent(close)
  useLayoutEffect(() => {
    if (open) return register?.(() => onClose())
  }, [open, register])
}
