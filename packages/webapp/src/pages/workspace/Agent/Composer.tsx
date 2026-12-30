import { IconArrowUp, IconPlayerStopFilled } from '@tabler/icons-react'
import { FC, FormEvent, KeyboardEvent, useState } from 'react'
import { useTranslation } from 'react-i18next'

import type { AgentModel } from './models'

import { Button } from '@/components'

import { ModelControls } from './ModelControls'

const MAX_TEXT_LENGTH = 10_000

interface ComposerProps {
  model: AgentModel
  isBusy?: boolean
  onSend: (text: string) => unknown
  onStop?: () => void
}

export const Composer: FC<ComposerProps> = ({ model, isBusy, onSend, onStop }) => {
  const { t } = useTranslation()
  const [text, setText] = useState('')
  const canSend = !isBusy && !!text.trim()

  async function handleSubmit(event?: FormEvent) {
    event?.preventDefault()

    if (canSend) {
      setText('')

      try {
        await onSend(text.trim())
      } catch {
        // Nothing was sent, so give the text back
        setText(text)
      }
    }
  }

  function handleKeyDown(event: KeyboardEvent) {
    // Enter also confirms a word in Japanese and Chinese keyboards
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      handleSubmit()
    }
  }

  return (
    <form className="mx-auto w-full max-w-3xl px-4 pb-4 lg:px-6" onSubmit={handleSubmit}>
      <div className="hf-card focus-within:border-input p-2">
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
            autoFocus={!window.heyform?.device?.mobile}
            onChange={event => setText(event.target.value)}
            onKeyDown={handleKeyDown}
          />
        </div>

        <div className="mt-1 flex items-center gap-2">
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
              loading={isBusy}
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
