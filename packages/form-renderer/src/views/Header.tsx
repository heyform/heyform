import type { FC } from 'react'
import { useCallback } from 'react'

import { getEndingRouteFields, sendMessageToParent } from '../utils'
import { resolveEnding } from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'

import { Countdown } from '../components/Countdown'
import { LanguageSwitcher } from '../components/LanguageSwitcher'
import { useStore } from '../store'
import { Progress } from './Progress'

// The welcome screen's header: only the language switcher, so a respondent can pick a language
// before starting, without starting the countdown
export const WelcomeHeader: FC = () => (
  <div className="heyform-header">
    <div className="heyform-header-wrapper">
      <div className="heyform-header-left" />
      <div className="heyform-header-right">
        <LanguageSwitcher />
      </div>
    </div>
  </div>
)

export const Header: FC = () => {
  const { state, dispatch } = useStore()

  async function handleCountdownEnd() {
    const ending = resolveEnding(
      getEndingRouteFields(state.allFields, state.thankYouFields),
      state.logics,
      state.parameters,
      state.values,
      true
    )
    const isDiscarded = !!ending?.properties?.discardSubmission

    // An ending that keeps its responses out of the form still has something to tell the
    // respondent, so it neither submits nor closes the embed
    let pseudonymId: string | undefined

    if (!isDiscarded) {
      const submitResult = await state.onSubmit?.(state.values, true)
      pseudonymId = submitResult ? submitResult.pseudonymId : undefined

      // Keep the embed open while it shows a response ID, so the respondent can note it down
      if (helper.isTrue(state.query.hideAfterSubmit) && !pseudonymId) {
        sendMessageToParent('HIDE_EMBED_MODAL')
      }
    }

    dispatch({
      type: 'setIsSubmitted',
      payload: {
        isSubmitted: true,
        // Show the ending the route leads to whether or not the response was saved
        thankYouFieldId: ending?.id,
        pseudonymId
      }
    })
  }

  const handleCountdownEndCallback = useCallback(handleCountdownEnd, [state.values])

  return (
    <div className="heyform-header">
      <div className="heyform-header-wrapper">
        <div className="heyform-header-left">
          {state.logo && (
            <div className="heyform-logo">
              <img src={state.logo} alt="" />
            </div>
          )}
        </div>

        <div className="heyform-header-right">
          <LanguageSwitcher />
          {state.settings?.enableTimeLimit && state.settings.timeLimit && (
            <Countdown settings={state.settings!} onEnd={handleCountdownEndCallback} />
          )}
          {state.settings?.enableProgress && <Progress />}
        </div>
      </div>
    </div>
  )
}
