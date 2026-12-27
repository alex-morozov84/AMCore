'use client'

import {
  type DragEventHandler,
  type ReactNode,
  type Ref,
  useRef,
  useState,
  useSyncExternalStore,
} from 'react'
import { useTranslations } from 'next-intl'

import { type ImageFailure, type ImagePolicy, prepareImage } from '@/shared/lib/prepare-image'

import { Alert, AlertDescription } from './alert'
import { Button } from './button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from './dropdown-menu'

export type FileRejection = ImageFailure | 'tooLarge' | 'count' | 'failed'
type Files = [File, ...File[]]
export type FilePickerView = {
  acceptFile: (file: File, current: () => boolean) => Promise<void>
  disabled: boolean
  busy: boolean
  error: string | null
  choose: () => void
  takePhoto?: () => void
  dropProps: { onDrop: DragEventHandler<HTMLElement>; onDragOver: DragEventHandler<HTMLElement> }
}
type Options = {
  label: string
  inputLabel?: string
  accept: readonly string[]
  maxBytes: number
  maxFiles: number
  camera?: 'user' | 'environment'
  prepareImage?: ImagePolicy
  disabled?: boolean
  onFiles: (files: Files) => void | Promise<void>
  onReject?: (reason: FileRejection) => void
  onPreparing?: (value: boolean) => void
  onStart?: () => () => boolean
  render?: (view: FilePickerView) => ReactNode
}

async function collect(files: File[], options: Options): Promise<Files | FileRejection> {
  if (files.length > options.maxFiles) return 'count'
  const accepted: File[] = []
  for (const file of files) {
    if (!options.accept.includes(file.type)) return 'invalidType'
    const result =
      options.prepareImage && file.type.startsWith('image/')
        ? await prepareImage(file, options.prepareImage, options.maxBytes)
        : file
    if (typeof result === 'string') return result
    if (result.size > options.maxBytes) return 'tooLarge'
    accepted.push(result)
  }
  const [first, ...rest] = accepted
  return first ? [first, ...rest] : 'count'
}

export function FileSourceButton({
  view,
  label,
  existing,
  capture,
  triggerRef,
}: {
  view: FilePickerView
  label: ReactNode
  existing: ReactNode
  capture?: { label: ReactNode; open: () => void }
  triggerRef?: Ref<HTMLButtonElement>
}) {
  // Base UI defers a pointer press until the next frame. Escape in that gap
  // belongs to this menu, even when its parent is a dismissible dialog.
  const opening = useRef<{ event: MouseEvent; cancelled: boolean } | null>(null)
  const trigger = (
    <Button
      ref={triggerRef}
      type="button"
      variant="outline"
      className="border-dashed"
      disabled={view.disabled}
      onClick={capture ? undefined : view.choose}
      {...view.dropProps}
    >
      {label}
    </Button>
  )
  return (
    <>
      {capture ? (
        <DropdownMenu
          onOpenChange={(open, details) => {
            const press = opening.current
            opening.current = null
            if (open && press?.cancelled && details.event === press.event) details.cancel()
          }}
        >
          <DropdownMenuTrigger
            render={trigger}
            disabled={view.disabled}
            onMouseDownCapture={(event) => {
              if (
                event.button === 0 &&
                event.currentTarget.getAttribute('aria-expanded') === 'false'
              )
                opening.current = { event: event.nativeEvent, cancelled: false }
            }}
            onKeyDownCapture={(event) => {
              if (event.key !== 'Escape' || !opening.current || opening.current.cancelled) return
              opening.current.cancelled = true
              event.preventDefault()
              event.stopPropagation()
            }}
          />
          <DropdownMenuContent className="min-w-56">
            <DropdownMenuItem className="min-h-11" onClick={view.choose}>
              {existing}
            </DropdownMenuItem>
            <DropdownMenuItem className="min-h-11" onClick={capture.open}>
              {capture.label}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      ) : (
        trigger
      )}
      {view.error && (
        <Alert variant="destructive">
          <AlertDescription>{view.error}</AlertDescription>
        </Alert>
      )}
    </>
  )
}

const subscribe = () => () => {}
const hasCapture = () => 'capture' in HTMLInputElement.prototype
const serverSnapshot = () => false

function PickerView({
  options,
  view,
  mixed,
}: {
  options: Options
  view: FilePickerView
  mixed: boolean
}) {
  const t = useTranslations('common.files')
  if (options.render) return options.render(view)
  return (
    <FileSourceButton
      label={options.label}
      existing={t(mixed ? 'mixed' : 'existing')}
      capture={view.takePhoto ? { open: view.takePhoto, label: t('take') } : undefined}
      view={options.onReject ? { ...view, error: null } : view}
    />
  )
}

export function FilePicker(options: Options) {
  const t = useTranslations('common.files')
  const regular = useRef<HTMLInputElement>(null)
  const camera = useRef<HTMLInputElement>(null)
  const guard = useRef<(() => boolean) | undefined>(undefined)
  const active = useRef(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<FileRejection | null>(null)
  const supportsCapture = useSyncExternalStore(subscribe, hasCapture, serverSnapshot)
  const images = options.accept.filter((type) => type.startsWith('image/'))
  const disabled = busy || options.disabled === true || options.maxFiles < 1

  function open(field: HTMLInputElement | null) {
    if (!field || disabled || active.current) return
    guard.current = options.onStart?.()
    field.click()
  }

  async function select(files: File[], current = guard.current ?? options.onStart?.()) {
    guard.current = undefined
    if (!files.length || disabled || active.current || current?.() === false) return
    active.current = true
    options.onPreparing?.(true)
    setBusy(true)
    setError(null)
    function reject(reason: FileRejection) {
      setError(reason)
      options.onReject?.(reason)
    }
    try {
      const result = await collect(files, options)
      options.onPreparing?.(false)
      if (!regular.current || current?.() === false) return
      if (typeof result === 'string') reject(result)
      else await options.onFiles(result)
    } catch {
      options.onPreparing?.(false)
      if (regular.current && current?.() !== false) reject('failed')
    } finally {
      active.current = false
      setBusy(false)
    }
  }

  const view: FilePickerView = {
    acceptFile: (file, current) => select([file], current),
    busy,
    disabled,
    error: error ? t(error) : null,
    choose: () => open(regular.current),
    takePhoto:
      options.camera && images.length && supportsCapture ? () => open(camera.current) : undefined,
    dropProps: {
      onDragOver(event) {
        if (event.dataTransfer.types.includes('Files')) event.preventDefault()
      },
      onDrop(event) {
        event.preventDefault()
        if (!disabled) void select(Array.from(event.dataTransfer.files), options.onStart?.())
      },
    },
  }
  function change(field: HTMLInputElement) {
    const files = Array.from(field.files ?? [])
    field.value = ''
    void select(files)
  }
  return (
    <>
      <PickerView options={options} view={view} mixed={images.length !== options.accept.length} />
      <input
        hidden
        ref={regular}
        type="file"
        aria-label={options.inputLabel ?? options.label}
        accept={options.accept.join(',')}
        multiple={options.maxFiles > 1}
        disabled={disabled}
        onChange={(event) => change(event.currentTarget)}
      />
      {options.camera && images.length > 0 && (
        <input
          hidden
          ref={camera}
          type="file"
          aria-label={t('take')}
          accept={images.join(',')}
          capture={options.camera}
          disabled={disabled}
          onChange={(event) => change(event.currentTarget)}
        />
      )}
    </>
  )
}
