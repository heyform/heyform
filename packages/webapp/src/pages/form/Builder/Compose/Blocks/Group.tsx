import { IconChevronRight } from '@tabler/icons-react'
import type { FC } from 'react'
import { useTranslation } from 'react-i18next'

import { htmlUtils } from '@heyform-inc/answer-utils'

import { useStoreContext } from '../../store'
import { FakeSubmit } from '../FakeSubmit'
import type { BlockProps } from './Block'
import { Block } from './Block'
import { Statement } from './Statement'

export const Group: FC<BlockProps> = ({ field, locale, ...restProps }) => {
  const { t } = useTranslation()
  const { dispatch } = useStoreContext()

  if (!field.properties?.renderInSinglePage) {
    return <Statement field={field} locale={locale} {...restProps} />
  }

  const children = field.properties?.fields || []

  function handleSelectChild(id: string) {
    dispatch({
      type: 'selectField',
      payload: {
        id,
        parentId: field.id
      }
    })
  }

  return (
    <Block className="heyform-group" field={field} locale={locale} {...restProps}>
      <div className="heyform-group-fields">
        {children.map(child => {
          const title =
            htmlUtils.plain(child.title as string) || t('form.builder.question.untitled')

          return (
            <div
              key={child.id}
              className="heyform-group-field border-current/20 hover:border-current/40 cursor-pointer rounded-md border border-dashed p-3 transition-colors"
              onClick={() => handleSelectChild(child.id)}
            >
              <div className="heyform-group-field-header">
                <span className="heyform-group-field-title">{title}</span>
                {child.validations?.required && (
                  <span className="heyform-group-field-required">*</span>
                )}
              </div>
              <div className="heyform-input opacity-60">
                <input
                  type="text"
                  disabled
                  placeholder={t('Your answer goes here', { lng: locale })}
                />
              </div>
            </div>
          )
        })}
      </div>

      <FakeSubmit
        text={field.properties?.buttonText || t('Next', { lng: locale })}
        icon={<IconChevronRight />}
      />
    </Block>
  )
}
