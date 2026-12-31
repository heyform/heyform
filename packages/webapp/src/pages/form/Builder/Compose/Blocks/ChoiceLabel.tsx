import type { InputRef } from '@heyform-inc/form-renderer'
import type { Choice } from '@heyform-inc/shared-types-enums'
import {
  FC,
  KeyboardEvent,
  Ref,
  RefObject,
  useEffect,
  useImperativeHandle,
  useRef,
  useState
} from 'react'
import { useTranslation } from 'react-i18next'

import { placeCaretAtEnd } from '../../RichText/utils'
import { escapeHtmlText, getChoiceLabelHTML, setChoiceLabelHTML } from '@heyform-inc/answer-utils'

import { RichText } from '../../RichText'

export type ChoiceLabelValue = Pick<Choice, 'label' | 'labelHTML'>

interface ChoiceLabelProps {
  ref?: Ref<InputRef>
  choice: Choice
  onChange?: (value: ChoiceLabelValue) => void
  onKeyDown?: (event: KeyboardEvent<HTMLElement>) => void
}

function toHTML(choice: ChoiceLabelValue): string {
  return getChoiceLabelHTML(choice.labelHTML) ?? escapeHtmlText(choice.label)
}

// Without links the label is the text exactly as typed
function readLabel(element: HTMLElement): ChoiceLabelValue {
  const { label, labelHTML } = setChoiceLabelHTML<Choice>({ id: '', label: '' }, element.innerHTML)

  return labelHTML
    ? { label, labelHTML }
    : { label: (element.textContent || '').replace(/\u00a0/g, ' ') }
}

// An option's label, edited in place. Selecting some of its text offers to link it.
export const ChoiceLabel: FC<ChoiceLabelProps> = ({ ref, choice, onChange, onKeyDown }) => {
  const { t } = useTranslation()
  const elementRef = useRef<HTMLDivElement>(null)
  const [isFocused, setIsFocused] = useState(false)

  const html = toHTML(choice)
  // What the editor holds, so a label is only written back when it was changed elsewhere:
  // writing it moves the caret
  const current = useRef<string>(undefined)

  function handleChange() {
    const element = elementRef.current!
    const value = readLabel(element)

    // The browser leaves a <br> in an emptied editor, which hides the placeholder
    if (!value.label && element.innerHTML) {
      element.innerHTML = ''
    } else if (!value.labelHTML && element.querySelector('a')) {
      // A link that isn't kept, such as one to javascript:, shouldn't look like it is
      element.innerHTML = toHTML(value as Choice)
      placeCaretAtEnd(element)
    }

    current.current = toHTML(value as Choice)
    onChange?.(value)
  }

  useImperativeHandle<InputRef, InputRef>(
    ref,
    () => ({
      focus() {
        elementRef.current && placeCaretAtEnd(elementRef.current)
      },
      blur() {
        elementRef.current?.blur()
      }
    }),
    []
  )

  useEffect(() => {
    if (elementRef.current && html !== current.current) {
      elementRef.current.innerHTML = html
      current.current = html
    }
  }, [html])

  return (
    <RichText
      className="heyform-choice-label"
      innerRef={elementRef as RefObject<HTMLDivElement>}
      linkOnly
      role="textbox"
      aria-label={t('form.builder.compose.choicePlaceholder')}
      placeholder={isFocused ? t('form.builder.compose.choicePlaceholder') : undefined}
      onFocus={() => setIsFocused(true)}
      onBlur={() => setIsFocused(false)}
      onKeyDown={onKeyDown}
      onChange={handleChange}
    />
  )
}
