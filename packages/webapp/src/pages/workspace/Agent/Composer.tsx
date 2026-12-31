import { AGENT_FILES } from '@heyform-inc/shared-types-enums'
import { IconArrowUp, IconPaperclip, IconPlayerStopFilled } from '@tabler/icons-react'
import { useEventListener } from 'ahooks'
import { ClipboardEvent, FC, FormEvent, KeyboardEvent, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { AgentModel } from './models'
import { cn } from '@/utils'

import { Button, Tooltip } from '@/components'

import { type Attachment, AttachmentList, useAttachments } from './Attachments'
import { ModelControls } from './ModelControls'
import { isPdf } from './files'

const MAX_TEXT_LENGTH = 10_000
// Other images are converted
const ACCEPT = ['image/*', ...AGENT_FILES.extensions.map(extension => `.${extension}`)].join()

// What the model can't read, or may not be able to
function findUnreadable(items: Attachment[], reads: AgentModel['reads']) {
  if (!reads) return
  const kinds = [
    { kind: 'images', isRead: reads.images, isUsed: items.some(({ preview }) => preview) },
    { kind: 'pdfs', isRead: reads.pdfs, isUsed: items.some(({ name }) => isPdf(name)) }
  ].filter(({ isRead, isUsed }) => isUsed && !isRead)
  return kinds.find(({ isRead }) => isRead === false) ?? kinds[0]
}

interface ComposerProps {
  model: AgentModel
  isBusy?: boolean
  onSend: (text: string, files: File[]) => unknown
  onStop?: () => void
}

export const Composer: FC<ComposerProps> = ({ model, isBusy, onSend, onStop }) => {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const [isSending, setSending] = useState(false)
  const [isDropping, setDropping] = useState(false)
  const formRef = useRef<HTMLFormElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)
  const { items, add, remove, clear } = useAttachments()

  const unreadable = findUnreadable(items, model.reads)
  const isBlocked = unreadable?.isRead === false
  const canSend =
    !isBusy &&
    !isSending &&
    !isBlocked &&
    (!!text.trim() || items.length > 0) &&
    items.every(({ file }) => file)

  async function handleSubmit(event?: FormEvent) {
    event?.preventDefault()

    if (!canSend) return
    const files = items.map(({ file }) => file!)

    if (files.length === 0) {
      setText('')

      try {
        await onSend(text.trim(), files)
      } catch {
        // Nothing was sent, so give the text back
        setText(text)
      }
      return
    }

    // Uploading takes a while, so everything stays until it's sent
    setSending(true)

    try {
      await onSend(text.trim(), files)
      setText('')
      clear()
    } catch {
      // Nothing was sent
    } finally {
      setSending(false)
    }
  }

  function handleFiles(files: Iterable<File>) {
    if (!isSending) add([...files])
  }

  function handlePaste(event: ClipboardEvent) {
    const { files, types } = event.clipboardData
    // Word and Excel add a picture of the text that is copied
    if (files.length > 0 && !types.includes('text/plain')) {
      event.preventDefault()
      handleFiles(files)
    }
  }

  // Files can be dropped anywhere on the chat
  const getChat = () => formRef.current?.parentElement
  const hasFiles = ({ dataTransfer }: DragEvent) => !!dataTransfer?.types.includes('Files')

  useEventListener(
    'dragover',
    (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      setDropping(true)
    },
    { target: getChat }
  )
  useEventListener(
    'dragleave',
    (event: DragEvent) => {
      if (!getChat()?.contains(event.relatedTarget as Node | null)) setDropping(false)
    },
    { target: getChat }
  )
  useEventListener(
    'drop',
    (event: DragEvent) => {
      if (!hasFiles(event)) return
      event.preventDefault()
      setDropping(false)
      handleFiles(event.dataTransfer!.files)
    },
    { target: getChat }
  )

  function handleKeyDown(event: KeyboardEvent) {
    // Enter also confirms a word in Japanese and Chinese keyboards
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      handleSubmit()
    }
  }

  return (
    <form
      ref={formRef}
      className="mx-auto w-full max-w-3xl px-4 pb-4 lg:px-6"
      onSubmit={handleSubmit}
    >
      <div
        className={cn('hf-card focus-within:border-input relative p-2', {
          'border-input': isDropping
        })}
      >
        {isDropping && (
          <div className="bg-foreground text-secondary absolute inset-0 z-[1] flex items-center justify-center rounded-[inherit] text-sm/6">
            {t('agent.files.drop')}
          </div>
        )}
        {items.length > 0 && (
          <AttachmentList items={items} isDisabled={isSending} onRemove={remove} />
        )}
        {unreadable && (
          <p
            className={cn('px-2 pb-1 text-sm/6', isBlocked ? 'text-error' : 'text-secondary')}
            role={isBlocked ? 'alert' : 'status'}
          >
            {t(`agent.files.${isBlocked ? 'cannotRead' : 'mayNotRead'}.${unreadable.kind}`, {
              model: model.model?.modelName
            })}
          </p>
        )}
        {/* The hidden copy of the text makes the field as tall as what's in it */}
        <div className="grid text-base sm:text-sm/6 [&>*]:col-start-1 [&>*]:row-start-1">
          <div
            aria-hidden="true"
            className="invisible max-h-48 overflow-hidden whitespace-pre-wrap break-words px-2 py-1.5"
          >
            {text + ' '}
          </div>
          <textarea
            className="scrollbar placeholder:text-secondary max-h-48 w-full resize-none border-0 bg-transparent px-2 py-1.5 text-base focus:ring-0 sm:text-sm/6"
            // Without text, "auto" would show an Arabic placeholder from left to right
            dir={text ? 'auto' : undefined}
            rows={1}
            value={text}
            maxLength={MAX_TEXT_LENGTH}
            placeholder={t('agent.placeholder')}
            aria-label={t('agent.placeholder')}
            readOnly={isSending}
            autoFocus={!window.heyform?.device?.mobile}
            onChange={event => setText(event.target.value)}
            onKeyDown={handleKeyDown}
            onPaste={handlePaste}
          />
        </div>

        <div className="mt-1 flex items-center gap-2">
          <input
            ref={inputRef}
            type="file"
            className="hidden"
            aria-label={t('agent.files.attach')}
            accept={ACCEPT}
            multiple
            onChange={event => {
              handleFiles(event.target.files ?? [])
              // Or the same file couldn't be picked again
              event.target.value = ''
            }}
          />
          <Tooltip label={t('agent.files.attach')}>
            <Button.Link
              className="-me-1"
              size="sm"
              iconOnly
              disabled={isSending}
              aria-label={t('agent.files.attach')}
              onClick={() => inputRef.current?.click()}
            >
              <IconPaperclip className="text-secondary h-5 w-5" />
            </Button.Link>
          </Tooltip>
          <ModelControls {...model} />
          {isBusy && onStop ? (
            <Button
              className="rounded-full"
              size="sm"
              iconOnly
              aria-label={t('agent.stop')}
              onClick={onStop}
            >
              <IconPlayerStopFilled className="h-4 w-4" />
            </Button>
          ) : (
            <Button
              className="rounded-full"
              size="sm"
              type="submit"
              iconOnly
              loading={isBusy || isSending}
              disabled={!canSend}
              aria-label={t('components.send')}
            >
              <IconArrowUp className="h-4 w-4" />
            </Button>
          )}
        </div>
      </div>

      <p className="text-secondary mt-2 text-center text-xs">{t('agent.notice')}</p>
    </form>
  )
}
