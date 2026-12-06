'use client'

import {
  createContext,
  type HTMLAttributes,
  type RefObject,
  useContext,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react'
import { useRender } from '@base-ui/react/use-render'

import {
  type AndroidBackLayer,
  useAndroidBackLayerIdentity,
  useAndroidBackRegistration,
} from './android-back'

type CloseAction = { close: () => void }
type PopupLayer = AndroidBackLayer & { actions: RefObject<CloseAction | null> }
const PopupContext = createContext<PopupLayer | null>(null)

export const AndroidBackPopupRoot = PopupContext

export function useAndroidBackPopupRoot<Actions extends CloseAction>(
  external: RefObject<Actions | null> | undefined
) {
  const parent = useContext(PopupContext)
  const actions = useRef<Actions>(null)
  useImperativeHandle(external, () => actions.current!, [])
  return useMemo(() => ({ parent, actions }), [parent])
}

/** Register a custom popup, or yield to its native handler when close is omitted. */
export function useAndroidBackLayer(
  element: RefObject<HTMLElement | null>,
  open: boolean,
  close?: () => void
) {
  const layer = useAndroidBackLayerIdentity(useContext(PopupContext))
  useAndroidBackRegistration(layer, element, open, close)
}

function RegisteredPopup<State extends { open: boolean }>({
  props,
  state,
  render,
  layer,
}: {
  props: HTMLAttributes<HTMLElement>
  state: State
  render?: useRender.RenderProp<State>
  layer: PopupLayer
}) {
  const element = useRef<HTMLElement>(null)
  useAndroidBackRegistration(layer, element, state.open, () => layer.actions.current?.close())
  return useRender({
    props: { ...props },
    ref: element,
    render: typeof render === 'function' ? (merged) => render(merged, state) : render,
  })
}

export function useAndroidBackPopup<State extends { open: boolean }>(
  render: useRender.RenderProp<State> | undefined
): useRender.RenderProp<State> | undefined {
  const layer = useContext(PopupContext)
  if (!layer) return render
  return (props, state) => (
    <RegisteredPopup props={props} state={state} render={render} layer={layer} />
  )
}
