'use client'

import { type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useFormatter, useTranslations } from 'next-intl'
import { Check, CircleAlert, Maximize, Minimize, RotateCcw, X } from 'lucide-react'

import type { useVideoRecorder } from '@/shared/lib/video-recorder'

import { Alert, AlertDescription } from './alert'
import { Button } from './button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from './dialog'
import { Viewfinder } from './video-viewfinder'
type Props = {
  camera: ReturnType<typeof useVideoRecorder>
  limit: number
  trigger: RefObject<HTMLButtonElement | null>
  choose: () => void
  attach: (file: File) => void
}

function tryExpand(node: HTMLElement) {
  if (document.fullscreenElement || !navigator.userActivation?.isActive) return
  try {
    void node.requestFullscreen({ navigationUI: 'hide' }).catch(() => {})
  } catch {
    // Recording remains available if the browser blocks fullscreen.
  }
}

export function RecorderDialog({ camera, limit, trigger, choose, attach }: Props) {
  const t = useTranslations('videoPicker')
  const format = useFormatter()
  const { state, cancel, open } = camera
  const panel = useRef<HTMLDivElement | null>(null)
  const retry = useRef(false)
  const panelRef = useCallback((node: HTMLDivElement | null) => {
    if (node === panel.current) return
    panel.current = node
    retry.current =
      !!node &&
      document.fullscreenEnabled &&
      !document.fullscreenElement &&
      matchMedia('(pointer: coarse)').matches
    if (node && retry.current) tryExpand(node)
  }, [])
  // A permission prompt can end fullscreen during opening. Respect later exits.
  useLayoutEffect(() => {
    if (state.phase === 'ready' && document.fullscreenElement) retry.current = false
  }, [state.phase])
  function startRecording() {
    if (retry.current && panel.current) tryExpand(panel.current)
    retry.current = false
    camera.record()
  }
  const [checked, check] = useState<{ url: string; valid: boolean; size?: string }>()
  const review = state.phase === 'review' && state
  const verified = review && checked?.url === review.url
  const error =
    state.phase === 'error' ? state.error : verified && !checked.valid ? 'invalid' : null
  const recording = state.phase === 'recording'
  const heading = t(error ? 'failed' : review ? 'review' : recording ? 'recording' : 'shoot')
  const description = t(
    error ? 'fallback' : review ? 'discard' : recording ? 'cancelHint' : 'orientation'
  )

  return (
    <Dialog
      open={state.phase !== 'idle'}
      onOpenChange={(visible) => {
        if (!visible) cancel()
      }}
    >
      <DialogContent
        ref={panelRef}
        showCloseButton={false}
        finalFocus={trigger}
        className="dark top-0 left-0 flex h-dvh max-w-none translate-x-0 translate-y-0 flex-col gap-0 overflow-hidden rounded-none bg-background p-0 text-foreground ring-0 sm:max-w-none"
      >
        <DialogTitle className="sr-only">{heading}</DialogTitle>
        <DialogDescription className="sr-only">{description}</DialogDescription>
        <Button
          type="button"
          size="icon"
          variant="ghost"
          aria-label={t('close')}
          onClick={cancel}
          className="absolute top-[max(0.75rem,env(safe-area-inset-top))] left-[max(0.75rem,env(safe-area-inset-left))] z-10 size-11 rounded-full bg-background/70 text-foreground backdrop-blur-md hover:bg-background/90 dark:hover:bg-background/90"
        >
          <X aria-hidden className="size-5" />
        </Button>
        {!error && !review && (
          <ScreenToggle
            onManual={() => {
              retry.current = false
            }}
          />
        )}
        {error ? (
          <section className="m-auto grid max-h-full w-full max-w-sm gap-4 overflow-auto px-5 py-16">
            <h2 className="text-xl font-semibold">{heading}</h2>
            <Alert variant="destructive">
              <CircleAlert aria-hidden />
              <AlertDescription>{t(error)}</AlertDescription>
            </Alert>
            <p className="text-sm text-muted-foreground">{description}</p>
            <Button type="button" className="min-h-11" onClick={choose}>
              {t('choose')}
            </Button>
            <Button type="button" className="min-h-11" variant="outline" onClick={open}>
              {t('retry')}
            </Button>
          </section>
        ) : review ? (
          <>
            {/* oxlint-disable-next-line jsx-a11y/media-has-caption -- Private local recording before attachment has no caption track. */}
            <video
              key={review.url}
              src={review.url}
              controls
              playsInline
              preload="auto"
              tabIndex={0}
              aria-label={heading}
              className="min-h-0 w-full flex-1 object-contain"
              onLoadedData={(e) => {
                check({
                  url: review.url,
                  valid: e.currentTarget.videoWidth > 0,
                  size: t('dimensions', {
                    width: e.currentTarget.videoWidth,
                    height: e.currentTarget.videoHeight,
                  }),
                })
                e.currentTarget.focus({ preventScroll: true })
              }}
              onError={() => check({ url: review.url, valid: false })}
            />
            <div className="mx-auto grid w-full max-w-lg grid-cols-2 gap-3 px-4 pt-3 pb-[max(1rem,env(safe-area-inset-bottom))]">
              <p className="col-span-2 text-center text-xs text-muted-foreground">
                {verified && checked.size} ·{' '}
                {format.number(review.file.size / 1e6, {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 1,
                })}{' '}
                {t('mb')} · {description}
              </p>
              <Button
                type="button"
                variant="outline"
                className="min-h-11 rounded-full"
                onClick={open}
              >
                <RotateCcw aria-hidden />
                {t('retake')}
              </Button>
              <Button
                type="button"
                className="min-h-11 rounded-full"
                disabled={!verified}
                onClick={() => attach(review.file)}
              >
                <Check aria-hidden />
                {t('attach')}
              </Button>
            </div>
          </>
        ) : (
          <Viewfinder
            key={camera.previewKey}
            start={startRecording}
            choose={choose}
            camera={camera}
            limit={limit}
          />
        )}
      </DialogContent>
    </Dialog>
  )
}

function ScreenToggle({ onManual }: { onManual: () => void }) {
  const t = useTranslations('videoPicker')
  const [full, setFull] = useState(false)
  const [failed, setFailed] = useState(false)
  useEffect(() => {
    function update() {
      setFull(!!document.fullscreenElement)
    }
    update()
    document.addEventListener('fullscreenchange', update)
    return () => document.removeEventListener('fullscreenchange', update)
  }, [])
  if (!document.fullscreenEnabled) return null
  return (
    <>
      <Button
        type="button"
        size="icon"
        variant="ghost"
        aria-label={t(full ? 'reduce' : 'expand')}
        className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-[max(0.75rem,env(safe-area-inset-right))] landscape:top-auto landscape:right-auto landscape:bottom-[max(0.75rem,env(safe-area-inset-bottom))] landscape:left-[max(0.75rem,env(safe-area-inset-left))] z-10 size-11 rounded-full bg-background/70 text-foreground backdrop-blur-md"
        onClick={async (e) => {
          onManual()
          setFailed(false)
          const panel = e.currentTarget.closest<HTMLElement>('[data-slot=dialog-content]')
          if (!panel) return
          try {
            if (document.fullscreenElement === panel) await document.exitFullscreen()
            else if (!document.fullscreenElement)
              await panel.requestFullscreen({ navigationUI: 'hide' })
          } catch {
            setFailed(true)
          }
        }}
      >
        {full ? <Minimize className="size-5" /> : <Maximize className="size-5" />}
      </Button>
      {failed && (
        <p role="alert" className="absolute top-16 z-10 self-center rounded-lg bg-background p-2">
          {t('fullscreenFailed')}
        </p>
      )}
    </>
  )
}
