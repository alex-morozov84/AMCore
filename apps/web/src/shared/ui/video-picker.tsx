'use client'

import { useEffect, useRef } from 'react'
import { useTranslations } from 'next-intl'
import { ChevronDown, FileVideo, Video } from 'lucide-react'

import { useVideoRecorder, type VideoPolicy } from '@/shared/lib/video-recorder'

import { FilePicker, type FilePickerView, FileSourceButton } from './file-picker'
import { RecorderDialog } from './video-recorder-dialog'

type Props = VideoPolicy & {
  label?: string
  disabled?: boolean
  onStart?: () => () => boolean
  onFile: (file: File) => void | Promise<void>
}

export function VideoPicker(props: Props) {
  const t = useTranslations('videoPicker')
  const label = props.label ?? t('attachVideo')
  return (
    <FilePicker
      label={label}
      accept={props.accept}
      maxBytes={props.maxBytes}
      maxFiles={1}
      disabled={props.disabled}
      onStart={props.onStart}
      onFiles={([file]) => props.onFile(file)}
      render={(view) => <VideoSources options={props} label={label} view={view} />}
    />
  )
}

function VideoSources({
  options,
  label,
  view,
}: {
  options: Props
  label: string
  view: FilePickerView
}) {
  const t = useTranslations('videoPicker')
  const camera = useVideoRecorder(options)
  const trigger = useRef<HTMLButtonElement>(null)
  const guard = useRef<() => boolean>(() => true)
  const { cancel } = camera
  useEffect(() => {
    if (options.disabled) cancel()
  }, [options.disabled, cancel])

  function open() {
    guard.current = options.onStart?.() ?? (() => true)
    camera.open()
  }

  return (
    <>
      <FileSourceButton
        view={view}
        triggerRef={trigger}
        label={
          <>
            <Video aria-hidden />
            {label}
            {camera.available && <ChevronDown aria-hidden />}
          </>
        }
        existing={
          <>
            <FileVideo aria-hidden />
            {t('choose')}
          </>
        }
        capture={
          camera.available
            ? {
                open,
                label: (
                  <>
                    <Video aria-hidden />
                    <span>
                      {t('shoot')}
                      <span className="block text-xs text-muted-foreground">
                        {t('permission', {
                          seconds: options.maxSeconds ?? 30,
                          size: options.maxBytes / 1e6,
                        })}
                      </span>
                    </span>
                  </>
                ),
              }
            : undefined
        }
      />
      <RecorderDialog
        camera={camera}
        limit={options.maxSeconds ?? 30}
        trigger={trigger}
        choose={() => {
          cancel()
          view.choose()
        }}
        attach={(file) => {
          cancel()
          void view.acceptFile(file, guard.current)
        }}
      />
    </>
  )
}
