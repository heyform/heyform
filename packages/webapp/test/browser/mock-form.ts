import type { FormSettings } from '@heyform-inc/shared-types-enums'
import type { Page } from '@playwright/test'

// Supply the complete publicForm selection. Apollo checks missing keys even on optional fields.
export async function mockForm(
  page: Page,
  id: string,
  fields: object[],
  settings: Partial<FormSettings> = {}
) {
  const publicForm = {
    id,
    teamId: 'team',
    memberId: 'owner',
    name: 'Feedback',
    description: null,
    interactiveMode: 1,
    kind: 1,
    stripe: null,
    settings: {
      active: true,
      metaTitle: null,
      captchaKind: null,
      googleRecaptchaKey: null,
      enableExpirationDate: false,
      expirationTimeZone: null,
      enabledAt: null,
      closedAt: null,
      enableTimeLimit: false,
      timeLimit: null,
      filterSpam: false,
      allowArchive: false,
      generatePseudonymId: false,
      password: null,
      requirePassword: false,
      enableQuotaLimit: false,
      quotaLimit: null,
      enableIpLimit: false,
      ipLimitCount: null,
      ipLimitTime: null,
      enableProgress: false,
      enableQuestionList: false,
      enableNavigationArrows: false,
      enableAutoAdvance: false,
      enableSubmitButtonText: false,
      submitButtonText: null,
      enableLanguageSwitcher: false,
      openLinksInNewTab: false,
      locale: 'en',
      sourceLanguage: 'en',
      languages: [],
      enableClosedMessage: false,
      closedFormTitle: null,
      closedFormDescription: null,
      removeBranding: false,
      ...settings
    },
    fields: fields.map(field => ({
      nextFieldId: null,
      titleSchema: null,
      description: null,
      validations: null,
      properties: null,
      layout: null,
      ...field
    })),
    drafts: [],
    hiddenFields: [],
    translations: null,
    logics: [],
    variables: [],
    fieldsUpdatedAt: 1,
    themeSettings: null,
    retentionAt: null,
    suspended: false,
    isDraft: false,
    status: 1,
    integrations: {}
  }
  // Like the server, a password-protected form has no content until it is unlocked
  const lockedForm = settings.requirePassword
    ? { ...publicForm, fields: [], drafts: [], logics: [], variables: [] }
    : publicForm
  await page.route('**/graphql', route => {
    const { query } = route.request().postDataJSON()
    if (query.includes('unlockPublicForm'))
      return route.fulfill({
        json: { data: { unlockPublicForm: { passwordToken: 'approved', form: publicForm } } }
      })
    if (query.includes('publicForm'))
      return route.fulfill({ json: { data: { publicForm: lockedForm } } })
    if (query.includes('openForm'))
      return route.fulfill({ json: { data: { openForm: 'test-token' } } })
    if (query.includes('completeSubmission'))
      return route.fulfill({ json: { data: { completeSubmission: { pseudonymId: 'HF-42' } } } })
    throw new Error('Unexpected GraphQL operation in public form test')
  })
}
