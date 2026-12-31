import { FormModel, HiddenFieldAnswer } from '@heyform-inc/shared-types-enums'

import { axios } from '../utils/axios'

const OPEN_FORM_GQL = `query openForm($input: OpenFormInput!) {
  openForm(input: $input)
}`

// The publicForm selection, which a locked form leaves out until its password is checked
const UNLOCK_PUBLIC_FORM_GQL = `query unlockPublicForm($input: VerifyPasswordInput!) {
  unlockPublicForm(input: $input) {
    passwordToken
    form {
      id
      teamId
      memberId
      name
      description
      interactiveMode
      kind
      stripe {
        accountId
        publishableKey
      }
      settings {
        captchaKind
        googleRecaptchaKey
        active
        enableExpirationDate
        expirationTimeZone
        enabledAt
        closedAt
        enableTimeLimit
        timeLimit
        filterSpam
        allowArchive
        generatePseudonymId
        password
        requirePassword
        enableQuotaLimit
        quotaLimit
        enableIpLimit
        ipLimitCount
        ipLimitTime
        enableProgress
        enableQuestionList
        enableNavigationArrows
        enableAutoAdvance
        enableSubmitButtonText
        submitButtonText
        enableLanguageSwitcher
        openLinksInNewTab
        locale
        sourceLanguage
        languages
        enableClosedMessage
        closedFormTitle
        closedFormDescription
        removeBranding
      }
      drafts {
        id
        nextFieldId
        title
        titleSchema
        description
        kind
        validations
        properties
        layout
      }
      fields {
        id
        nextFieldId
        title
        titleSchema
        description
        kind
        validations
        properties
        layout
      }
      translations
      hiddenFields {
        id
        name
      }
      logics
      variables
      fieldsUpdatedAt
      themeSettings {
        logo
        favicon
        theme
      }
      retentionAt
      suspended
      isDraft
      status
      integrations
    }
  }
}`

const UPLOAD_FILE_TOKEN_GQL = `mutation uploadFileToken($input: UploadFormFileInput!) {
  uploadFileToken(input: $input) {
    token
    urlPrefix
    key
  }
}`

const COMPLETE_SUBMISSION_GQL = `mutation completeSubmission($input: CompleteSubmissionInput!) {
	completeSubmission(input: $input) {
	  clientSecret
	  pseudonymId
	}
}`

export class EndpointService {
  static async openForm(formId: string): Promise<string> {
    const result = await axios({
      query: OPEN_FORM_GQL,
      variables: {
        input: {
          formId
        }
      }
    })
    return result.openForm
  }

  static async unlockPublicForm(
    formId: string,
    password: string
  ): Promise<{ passwordToken: string; form: FormModel }> {
    const result = await axios({
      query: UNLOCK_PUBLIC_FORM_GQL,
      variables: {
        input: {
          formId,
          password
        }
      }
    })
    return result.unlockPublicForm
  }

  static async uploadFileToken(
    formId: string,
    filename: string,
    mime: string
  ): Promise<{
    token: string
    urlPrefix: string
    key: string
  }> {
    const result = await axios({
      query: UPLOAD_FILE_TOKEN_GQL,
      variables: {
        input: {
          formId,
          filename,
          mime
        }
      }
    })
    return result.uploadFileToken
  }

  static async completeSubmission(input: {
    formId: string
    contactId?: string
    openToken: string
    passwordToken?: string
    answers: Record<string, Any>
    hiddenFields: HiddenFieldAnswer[]
    // Google reCAPTCHA token
    recaptchaToken?: string
    partialSubmission?: boolean
    // The form's language the respondent answered in
    language?: string
  }): Promise<{ clientSecret?: string; pseudonymId?: string }> {
    const result = await axios({
      query: COMPLETE_SUBMISSION_GQL,
      variables: {
        input
      }
    })
    return result.completeSubmission
  }
}
