import type { FC } from 'react'

import { getEndingRouteFields, sendMessageToParent } from '../utils'
import { resolveEnding } from '@heyform-inc/answer-utils'
import { helper } from '@heyform-inc/utils'

import { Countdown } from '../components/Countdown'
import { startSubmission, useStore } from '../store'
import { Progress } from './Progress'

export const Header: FC = () => {
  const { state, dispatch } = useStore()

  async function handleCountdownEnd() {
    if (!startSubmission(state)) return

    const values = { ...state.values, ...state.submissionRef?.current.getActiveAnswer?.() }
    const ending = resolveEnding(
      getEndingRouteFields(state.allFields, state.thankYouFields),
      state.logics,
      state.parameters,
      values,
      true
    )
    const isDiscarded = !!ending?.properties?.discardSubmission

    // An ending that keeps its responses out of the form still has something to tell the
    // respondent, so it neither submits nor closes the embed
    let pseudonymId: string | undefined

    if (!isDiscarded) {
      try {
        const submitResult = await state.onSubmit?.(values, true)
        pseudonymId = submitResult ? submitResult.pseudonymId : undefined
      } catch (err) {
        if (state.submissionRef) state.submissionRef.current.locked = false
        console.error(err)
        return
      }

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
          {state.settings?.enableTimeLimit &&
            state.settings.timeLimit &&
            state.openedAt !== null && (
              <Countdown
                settings={state.settings}
                openedAt={state.openedAt}
                onEnd={handleCountdownEnd}
              />
            )}
          {state.settings?.enableProgress && <Progress />}
        </div>
      </div>
    </div>
  )
}
