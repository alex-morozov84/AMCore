import { useCallback, useRef, useState } from 'react'
import { useTranslations } from 'next-intl'
import {
  Aperture,
  ArrowLeftRight,
  Images,
  LoaderCircle,
  Minus,
  Plus,
  RefreshCw,
} from 'lucide-react'

import type { useVideoRecorder } from '@/shared/lib/video-recorder'

import { Button } from './button'
function time(seconds: number) {
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, '0')).join(':')
}

export function Viewfinder({
  camera,
  limit,
  choose,
  start,
}: {
  camera: ReturnType<typeof useVideoRecorder>
  limit: number
  choose: () => void
  start: () => void
}) {
  const t = useTranslations('videoPicker')
  const { previewRef, state, stop } = camera
  const [[width, height], setSize] = useState([0, 0] as [number, number])
  const size = width ? t('dimensions', { width, height }) : ''
  const preview = useCallback(
    (node: HTMLVideoElement | null) => {
      previewRef(node)
      if (!node) return
      function resize() {
        if (node?.videoWidth) setSize([node.videoWidth, node.videoHeight])
      }
      node.addEventListener('resize', resize)
      node.addEventListener('loadedmetadata', resize)
      return () => {
        node.removeEventListener('resize', resize)
        node.removeEventListener('loadedmetadata', resize)
        previewRef(null)
      }
    },
    [previewRef]
  )
  const recording = state.phase === 'recording'
  const long = Math.max(width, height),
    short = Math.min(width, height)
  const fhd = long === 1920 && short === 1080
  const hd = long === 1280 && short === 720
  const uhd = long === 3840 && short === 2160
  const modes = state.phase === 'ready' ? state.modes : []
  const next = modes[(modes.indexOf(uhd ? 2160 : fhd ? 1080 : hd ? 720 : 0) + 1) % modes.length]
  const zoom = state.phase === 'ready' && state.range ? state.zoom : undefined
  const fingers = useRef(new Map<number, { x: number; y: number }>())
  const pinch = useRef<{ distance: number; zoom: number } | null>(null)
  function distance() {
    const [a, b] = Array.from(fingers.current.values())
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0
  }
  function release(e: React.PointerEvent) {
    fingers.current.delete(e.pointerId)
    pinch.current = null
  }
  const switching = state.phase === 'ready' && (state.switching || state.health === 'checking')
  const quality = uhd ? 'UHD' : fhd ? 'FHD' : hd ? 'HD' : ''
  const format = (
    <span aria-live="polite" className="flex items-center gap-2">
      {quality && <strong>{quality}</strong>}
      <span className="flex flex-col items-start text-xs leading-tight tabular-nums">{size}</span>
    </span>
  )
  const waiting = state.phase === 'opening' || state.phase === 'finishing'
  return (
    <>
      <video
        ref={preview}
        muted
        playsInline
        aria-label={t('live')}
        className={
          zoom
            ? 'absolute inset-0 size-full touch-none object-contain'
            : 'absolute inset-0 size-full object-contain'
        }
        onPointerDown={(e) => {
          if (!zoom || e.pointerType !== 'touch' || fingers.current.size >= 2) return
          e.currentTarget.setPointerCapture(e.pointerId)
          fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (distance() > 0) pinch.current = { distance: distance(), zoom }
        }}
        onPointerMove={(e) => {
          if (!zoom || !fingers.current.has(e.pointerId)) return
          fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY })
          if (pinch.current)
            void camera.setZoom((pinch.current.zoom * distance()) / pinch.current.distance)
        }}
        onPointerUp={release}
        onPointerCancel={release}
        onLostPointerCapture={release}
      />
      {waiting ? (
        <div
          role="status"
          className="absolute inset-0 flex items-center justify-center gap-2 bg-background/80"
        >
          <LoaderCircle aria-hidden className="size-5 motion-safe:animate-spin" />
          {t(state.phase === 'opening' ? 'opening' : 'finishing')}
        </div>
      ) : (
        <>
          <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] left-1/2 flex h-11 -translate-x-1/2 items-center">
            {recording ? (
              <span
                role="timer"
                className="flex items-center gap-2 rounded-xl bg-destructive px-3 py-1.5 text-base font-semibold whitespace-nowrap text-destructive-foreground tabular-nums"
              >
                {time(state.seconds)} / {time(limit)}
              </span>
            ) : !next || modes.length < 2 ? (
              <span className="rounded-full bg-background/85 px-4 py-2 text-sm tabular-nums">
                {format}
              </span>
            ) : (
              <Button
                type="button"
                variant="ghost"
                aria-disabled={!!switching || !size}
                className="h-11 gap-2 rounded-full bg-background/75 px-3 text-foreground backdrop-blur-md hover:bg-background/90 dark:hover:bg-background/90"
                onClick={() => void camera.setResolution(next)}
              >
                {format}
                <span className="sr-only">
                  {t('resolution', { target: next === 2160 ? 'UHD' : next === 720 ? 'HD' : 'FHD' })}
                </span>
                {switching ? (
                  <LoaderCircle aria-hidden className="motion-safe:animate-spin" />
                ) : (
                  <ArrowLeftRight aria-hidden />
                )}
              </Button>
            )}
          </div>
          {state.phase === 'ready' && (
            <>
              <Button
                type="button"
                size="icon"
                variant="ghost"
                aria-label={t('choose')}
                onClick={choose}
                className="absolute bottom-[max(2.25rem,calc(env(safe-area-inset-bottom)+1rem))] left-[max(2.25rem,env(safe-area-inset-left))] size-12 rounded-full bg-background/75 text-foreground ring-1 ring-foreground/30 backdrop-blur-md hover:bg-background/90 landscape:top-[max(0.75rem,env(safe-area-inset-top))] landscape:right-[calc(max(1.25rem,env(safe-area-inset-right))+1rem)] landscape:bottom-auto landscape:left-auto dark:hover:bg-background/90"
              >
                <Images className="size-6" aria-hidden />
              </Button>
              {!state.front && state.rear.length > 1 && (
                <Button
                  type="button"
                  variant="ghost"
                  aria-disabled={!!switching}
                  onClick={() =>
                    camera.selectRear(
                      state.rear[
                        (state.rear.findIndex((d) => d.id === state.selected) + 1) %
                          state.rear.length
                      ]!.id
                    )
                  }
                  className="absolute top-[max(4rem,calc(env(safe-area-inset-top)+3.25rem))] left-1/2 h-11 -translate-x-1/2 rounded-full bg-background/85 px-4 text-foreground backdrop-blur-md hover:bg-background/90 landscape:top-1/2 landscape:left-[max(0.75rem,env(safe-area-inset-left))] landscape:size-12 landscape:translate-x-0 landscape:-translate-y-1/2 landscape:px-0 dark:hover:bg-background/90"
                >
                  <Aperture aria-hidden className="size-5" />
                  <span className="landscape:sr-only">{t('changeLens')}</span>
                </Button>
              )}
              {!!zoom && state.range && (
                <div
                  role="group"
                  aria-label={t('zoom')}
                  className="absolute bottom-[calc(max(1.25rem,env(safe-area-inset-bottom))+6rem)] left-1/2 flex -translate-x-1/2 rounded-full bg-background/80 p-1 backdrop-blur-md landscape:top-1/2 landscape:right-[calc(max(1.25rem,env(safe-area-inset-right))+6rem)] landscape:bottom-auto landscape:left-auto landscape:translate-x-0 landscape:-translate-y-1/2 landscape:flex-col"
                >
                  <Button
                    type="button"
                    aria-label={t('out')}
                    size="icon"
                    variant="ghost"
                    className="size-11 rounded-full"
                    onClick={() =>
                      void camera.setZoom(zoom - Math.max(0.5, state.range?.step ?? 0))
                    }
                  >
                    <Minus aria-hidden />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="h-11 min-w-14 rounded-full bg-warning-soft px-1 text-warning tabular-nums"
                    onClick={() => void camera.setZoom(1)}
                  >
                    {Number(zoom.toFixed(2))}×<span className="sr-only">{t('resetZoom')}</span>
                  </Button>
                  <Button
                    type="button"
                    aria-label={t('in')}
                    size="icon"
                    variant="ghost"
                    className="size-11 rounded-full"
                    onClick={() =>
                      void camera.setZoom(zoom + Math.max(0.5, state.range?.step ?? 0))
                    }
                  >
                    <Plus aria-hidden />
                  </Button>
                </div>
              )}
            </>
          )}
          {state.phase === 'ready' && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              aria-label={t(state.front ? 'rear' : 'front')}
              aria-disabled={!!switching}
              onClick={camera.flip}
              className="absolute right-[max(2.25rem,env(safe-area-inset-right))] bottom-[max(2.25rem,calc(env(safe-area-inset-bottom)+1rem))] size-12 rounded-full bg-background/75 text-foreground ring-1 ring-foreground/30 backdrop-blur-md hover:bg-background/90 landscape:right-[calc(max(1.25rem,env(safe-area-inset-right))+1rem)] landscape:bottom-[max(0.75rem,env(safe-area-inset-bottom))] dark:hover:bg-background/90"
            >
              <RefreshCw className="size-6" aria-hidden />
            </Button>
          )}
          {state.phase === 'ready' && (state.refused || state.flipFailed || state.zoomFailed) && (
            <p
              role="alert"
              className="absolute top-[calc(max(0.75rem,env(safe-area-inset-top))+7rem)] max-w-64 self-center rounded-xl bg-background/90 px-3 py-2 text-center text-sm"
            >
              {t(
                state.zoomFailed
                  ? 'zoomFailed'
                  : state.flipFailed
                    ? 'flipFailed'
                    : 'unsupportedSize'
              )}
            </p>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label={t(recording ? 'stop' : 'start')}
            disabled={
              !!switching ||
              (state.phase === 'ready' && state.health === 'waitingFrames') ||
              (!recording && state.phase !== 'ready')
            }
            onClick={recording ? stop : start}
            className="absolute bottom-[max(1.25rem,env(safe-area-inset-bottom))] left-1/2 size-20 -translate-x-1/2 rounded-full border-4 border-foreground bg-background/50 shadow-lg backdrop-blur-md hover:bg-background/70 landscape:top-1/2 landscape:right-[max(1.25rem,env(safe-area-inset-right))] landscape:left-auto landscape:translate-x-0 landscape:-translate-y-1/2"
          >
            <span
              aria-hidden
              className={
                recording
                  ? 'size-8 rounded-lg bg-destructive motion-safe:transition-all'
                  : 'size-16 rounded-full bg-destructive motion-safe:transition-all'
              }
            />
          </Button>
        </>
      )}
    </>
  )
}
