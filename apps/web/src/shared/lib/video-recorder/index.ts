import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'

import { type Capture, supportedFormat, type VideoPolicy, videoSession } from './session'
import type { Cameras } from './source'

import 'client-only'
export type { Capture, VideoPolicy }
const subscribe = () => () => {}
const serverSnapshot = () => false

/** Mount a muted inline video from opening through recording.
 * Bind both key={previewKey} and ref={previewRef} so each camera gets its own element.
 */
export function useVideoRecorder(policy: VideoPolicy) {
  const available = useSyncExternalStore(
    subscribe,
    () => !!supportedFormat(policy.accept),
    serverSnapshot
  )
  const [state, setState] = useState<Capture>({ phase: 'idle' })
  const [previewKey, nextPreview] = useState(0)
  const current = useRef<ReturnType<typeof videoSession> | null>(null)
  const previewRef = useCallback((node: HTMLVideoElement | null) => {
    void current.current?.connect(node)
  }, [])
  useEffect(() => () => current.current?.dispose(), [])

  const cancel = useCallback(() => {
    current.current?.dispose()
    current.current = null
    setState({ phase: 'idle' })
  }, [])

  const cameras = useRef<Cameras>({})
  function start(facing?: 'user' | 'environment', id?: string) {
    current.current?.dispose()
    const session = videoSession(policy, setState, cameras.current)
    current.current = session
    nextPreview((key) => key + 1)
    void session.open(facing, id)
  }

  return {
    available,
    state,
    previewKey,
    previewRef,
    open: () => start(),
    selectRear: (id: string) => {
      if (
        state.phase !== 'ready' ||
        state.switching ||
        state.front ||
        !state.rear.some((d) => d.id === id)
      )
        return
      start('environment', id)
    },
    flip: () => {
      if (state.phase === 'ready' && !state.switching) start(state.front ? 'environment' : 'user')
    },
    cancel,
    setZoom: (value: number) => current.current?.setZoom(value),
    setResolution: (height: number) => current.current?.setResolution(height),
    record: () => current.current?.record(),
    stop: () => current.current?.stop(),
  }
}
