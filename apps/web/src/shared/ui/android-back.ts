import { type RefObject, useEffectEvent, useLayoutEffect, useMemo } from 'react'
import { flushSync } from 'react-dom'

import 'client-only'

type Watcher = EventTarget & { destroy(): void }
export interface AndroidBackLayer {
  parent: AndroidBackLayer | null
}
interface Entry {
  layer: AndroidBackLayer
  close?: () => void
}

const coordinators = new WeakMap<Window, ReturnType<typeof createCoordinator>>()

function isDescendant(layer: AndroidBackLayer, parent: AndroidBackLayer) {
  for (let ancestor = layer.parent; ancestor; ancestor = ancestor.parent) {
    if (ancestor === parent) return true
  }
  return false
}

function createCoordinator(CloseWatcher: new () => Watcher) {
  const layers: Entry[] = []
  let watcher: Watcher | undefined

  function sync() {
    // A native popup or Drawer can own the gesture without a second watcher.
    if (!layers.at(-1)?.close) {
      watcher?.destroy()
      watcher = undefined
      return
    }
    if (watcher) return
    const active = new CloseWatcher()
    watcher = active
    active.addEventListener(
      'close',
      () => {
        if (watcher !== active) return
        watcher = undefined
        // Commit the next layer before a subsequent Android Back request.
        flushSync(() => layers.at(-1)?.close?.())
        sync()
      },
      { once: true }
    )
  }

  return (entry: Entry) => {
    const childIndex = layers.findIndex(({ layer }) => isDescendant(layer, entry.layer))
    layers.splice(childIndex === -1 ? layers.length : childIndex, 0, entry)
    sync()
    return () => {
      layers.splice(layers.indexOf(entry), 1)
      sync()
    }
  }
}

export function useAndroidBackRegistration(
  layer: AndroidBackLayer,
  element: RefObject<HTMLElement | null>,
  open: boolean,
  close?: () => void
) {
  const onClose = useEffectEvent(() => close?.())
  const ownsGesture = close !== undefined
  useLayoutEffect(() => {
    const owner = element.current?.ownerDocument.defaultView as
      (Window & { CloseWatcher?: new () => Watcher }) | null | undefined
    if (!open || !owner?.CloseWatcher || !/Android/i.test(owner.navigator.userAgent)) return
    let register = coordinators.get(owner)
    if (!register) {
      register = createCoordinator(owner.CloseWatcher)
      coordinators.set(owner, register)
    }
    return register({ layer, close: ownsGesture ? () => onClose() : undefined })
  }, [element, layer, open, ownsGesture])
}

export function useAndroidBackLayerIdentity(parent: AndroidBackLayer | null) {
  return useMemo(() => ({ parent }), [parent])
}
