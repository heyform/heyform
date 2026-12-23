import { IconCheck, IconPhoto } from '@tabler/icons-react'
import clsx from 'clsx'
import { FC, MouseEvent, ReactNode, useCallback, useMemo } from 'react'

import { isURL, stopEvent, useKey, useTranslation } from '../utils'
import { helper } from '@heyform-inc/utils'

import { IComponentProps } from '../typings'
import { Input } from './Input'

export interface ChoiceRadioOption {
  keyName?: string
  label: string
  // The label with its links, already sanitized
  labelHTML?: string
  value: any
  icon?: ReactNode
  image?: string
  enableImage?: boolean
  disabled?: boolean
}

interface ChoiceRadioProps extends ChoiceRadioOption, Omit<IComponentProps, 'onClick'> {
  isChecked?: boolean
  isOther?: boolean
  isHotkeyShow?: boolean
  onBlur?: () => void
  onClick?: (value: any) => void
  onChange?: (value: any) => void
}

// Following a link in the label doesn't choose the option
function handleLinkClick(event: MouseEvent<HTMLElement>) {
  if ((event.target as HTMLElement).closest('a')) {
    event.stopPropagation()
  }
}

export const ChoiceRadio: FC<ChoiceRadioProps> = ({
  className,
  keyName,
  image,
  label,
  labelHTML,
  value,
  icon,
  enableImage,
  isHotkeyShow,
  disabled,
  isChecked,
  isOther,
  onBlur,
  onClick,
  onChange,
  ...restProps
}) => {
  const { t } = useTranslation()

  const handleClick = useCallback(
    (event: any) => {
      stopEvent(event)

      if (!disabled) {
        onClick?.(value)
      }
    },
    [disabled, onClick, value]
  )

  const handleInputChange = useCallback(
    (newValue: any) => {
      onChange?.(newValue)
    },
    [onChange]
  )

  const labelChildren = useMemo(() => {
    if (isOther) {
      if (!isChecked) {
        return <div className="heyform-radio-label-text">{value || label}</div>
      }

      return (
        <Input
          value={value}
          placeholder={t('Type your answer')}
          onBlur={onBlur}
          onClick={stopEvent}
          onChange={handleInputChange}
        />
      )
    }

    if (labelHTML) {
      return <span onClick={handleLinkClick} dangerouslySetInnerHTML={{ __html: labelHTML }} />
    }

    return label
  }, [isChecked, isOther, label, labelHTML, value])

  useKey(keyName?.toLowerCase() as string, handleClick)

  return (
    <div
      className={clsx(
        'heyform-radio',
        {
          'heyform-radio-selected': isChecked
        },
        className
      )}
      onClick={handleClick}
      {...restProps}
    >
      <div className="heyform-radio-container">
        {enableImage && (
          <div className="heyform-radio-image">
            {isURL(image) ? (
              <img
                src={image}
                alt={helper.isValid(label) ? label : t('Choice {{index}}', { index: keyName })}
              />
            ) : icon ? (
              icon
            ) : (
              <IconPhoto className="heyform-radio-placeholder" />
            )}
          </div>
        )}
        <div className="heyform-radio-content">
          {keyName && isHotkeyShow && <div className="heyform-radio-hotkey">{keyName}</div>}
          <div className="heyform-radio-label">{labelChildren}</div>
        </div>
        <div className="heyform-radio-icon">
          <IconCheck />
        </div>
      </div>
    </div>
  )
}
