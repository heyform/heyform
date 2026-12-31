import { CaptchaKindEnum, FormField, FormStatusEnum } from '@heyform-inc/shared-types-enums'
import { InjectQueue } from '@nestjs/bull'
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { Queue } from 'bull'

import { AIModelService } from './ai-model.service'
import { RedisService } from './redis.service'
import { TeamService } from './team.service'
import { GOOGLE_RECAPTCHA_KEY } from '@environments'
import { getFormTranslationSource, getSubmitButtonText, htmlUtils } from '@heyform-inc/answer-utils'
import { helper, pickObject, timestamp } from '@heyform-inc/utils'
import type { FormModel } from '@model'
import {
  ConditionalTranslationWrite,
  TranslatedString,
  applyTranslationPathResets,
  createConditionalTranslationWriter,
  getClosedFormTranslations,
  getLatestFormFields,
  getOutdatedTranslationUpdates,
  getPendingTranslations,
  getPublicTranslations,
  getTranslationChanges,
  getTranslationPathResets,
  getTranslationTargetLanguages,
  isMissingTranslation,
  mapToObject,
  normalizeTranslationLanguages,
  toStoredTranslation
} from '@utils'

import { deleteAgentFiles } from '../agent/agent-file-store'
import { AgentChatRepository } from '../repository/agent-chat/agent-chat.repository'
import {
  Form,
  FormData,
  FormFilter,
  FormRepository,
  NewForm
} from '../repository/form/form.repository'
import { streamTranslationCells, translationCells } from './translation-stream'

interface UpdateFieldOptions {
  formId: string
  fieldId: string
  updates: Record<string, any>
}

// Existing resolvers and guards use these accessors on service results.
function serviceForm(form: Form) {
  if (!form) return null
  const value = { ...form, _id: form.id }
  return Object.defineProperties(value, {
    get: { value: (key: string) => value[key] },
    toObject: { value: () => ({ ...value }) }
  }) as Form & FormModel
}

function isPublicFormClosed(form: Form) {
  const settings = form?.settings
  const now = timestamp()
  return (
    form?.suspended ||
    !settings?.active ||
    (settings.enableExpirationDate &&
      (now < settings.enabledAt || (now > settings.closedAt && settings.closedAt > 0)))
  )
}

@Injectable()
export class FormService {
  constructor(
    private readonly forms: FormRepository,
    private readonly teamService: TeamService,
    @InjectQueue('TranslateFormQueue')
    private readonly translateFormQueue: Queue,
    private readonly redisService: RedisService,
    private readonly aiModelService: AIModelService,
    private readonly chats: AgentChatRepository
  ) {}

  async findById(id: string) {
    const form = await this.forms.findById(id)
    return serviceForm(form)
  }

  async findByIdInTeam(id: string, teamId: string) {
    const form = await this.forms.findById(id, teamId)
    return serviceForm(form)
  }

  private async list(filter: FormFilter) {
    return (await this.forms.list(filter)).map(serviceForm)
  }

  findAllInTeam(teamId: string | string[]) {
    return this.list({ teamIds: [teamId].flat() })
  }

  findAllInProject(projectId: string) {
    return this.list({ projectIds: [projectId] })
  }

  async findRecentInTeam(
    teamId: string,
    projectIds: string[],
    limit = 10,
    status = FormStatusEnum.NORMAL
  ) {
    if (helper.isEmpty(projectIds)) return []
    return this.list({ teamIds: [teamId], projectIds, limit, status, recentFirst: true })
  }

  async searchInTeam(teamId: string, projectIds: string[], keyword: string) {
    if (helper.isEmpty(projectIds)) return []
    return this.list({ teamIds: [teamId], projectIds, keyword, recentFirst: true })
  }

  findAllInTrash() {
    return this.list({ status: FormStatusEnum.TRASH, expiredAt: timestamp() })
  }

  findAll(projectId: string | string[], status: FormStatusEnum, keyword?: string) {
    return this.list({ projectIds: [projectId].flat(), status, keyword, recentFirst: true })
  }

  findAllByIds(ids: string[]) {
    return this.list({ ids })
  }

  countMaps(ids: string[]) {
    return this.forms.counts('projectId', ids)
  }

  _internalCountAll() {
    return this.forms.count()
  }

  countAll(teamId: string) {
    return this.forms.count(teamId)
  }

  countAllInTeams(ids: string[]) {
    return this.forms.counts('teamId', ids)
  }

  create({ _id, ...data }: NewForm & { _id?: string }) {
    return this.forms.create({ ...data, id: data.id ?? _id })
  }

  update(id: string, values: Partial<FormData>) {
    return this.forms.update([id], { values })
  }

  updateDraft(
    id: string,
    expectedVersion: number,
    draft: Pick<FormData, '_drafts' | 'draftLogics' | 'fieldsUpdatedAt'>
  ) {
    return this.forms.update([id], {
      expectedVersion,
      values: { ...draft, version: expectedVersion + 1 }
    })
  }

  updateMany(ids: string[], values: Partial<FormData>) {
    return this.forms.update(ids, { values })
  }

  updateSettings(
    id: string,
    settings: Partial<FormData['settings']>,
    name?: string,
    removeLanguages?: string[]
  ) {
    return this.forms.update([id], {
      settings,
      removeLanguages,
      values: name === undefined ? {} : { name }
    })
  }

  updateThemeSettings(id: string, themeSettings: Partial<FormData['themeSettings']>) {
    return this.forms.update([id], { themeSettings })
  }

  moveToTrash(id: string | string[], retentionAt?: number) {
    return this.forms.update([id].flat(), {
      settings: { active: false },
      values: {
        status: FormStatusEnum.TRASH,
        ...(retentionAt === undefined ? {} : { retentionAt })
      }
    })
  }

  restoreFromTrash(id: string) {
    return this.forms.update([id], {
      settings: { active: false },
      values: { status: FormStatusEnum.NORMAL, retentionAt: -1 }
    })
  }

  revokeStripeAccount(id: string) {
    return this.forms.update([id], { revokeStripe: true })
  }

  publish(
    id: string,
    form: FormData,
    draft: Pick<FormData, 'fields' | 'logics' | 'version' | 'fieldsUpdatedAt'>
  ) {
    return this.forms.update([id], {
      expectedVersion: draft.version,
      values: {
        ...draft,
        version: draft.version + 1,
        draftLogics: draft.logics,
        _drafts: JSON.stringify(draft.fields),
        ...(!form.publishedAt ? { publishedAt: draft.fieldsUpdatedAt } : {})
      },
      settings: { active: true },
      translations: getOutdatedTranslationUpdates(
        form.fields,
        draft.fields,
        mapToObject(form.translations)
      )
    })
  }

  async saveTranslations(
    id: string,
    language: string,
    existing: Record<string, unknown> | undefined,
    strings: TranslatedString[]
  ) {
    const resets = getTranslationPathResets(existing, strings)
    for (const { path, value } of resets)
      await this.forms.writeTranslations(id, language, [{ path, value: {}, expected: value }])
    const changes = getTranslationChanges(applyTranslationPathResets(existing, resets), strings)
    return this.forms.update([id], {
      translations: changes.map(change => ({ ...change, language }))
    })
  }

  applyTranslationWrite(id: string, language: string, write: ConditionalTranslationWrite) {
    return this.forms.writeTranslations(id, language, write)
  }

  migrateLegacyPassword(id: string, oldPassword: string, password: string) {
    return this.forms.migrateLegacyPassword(id, oldPassword, password)
  }

  async delete(id: string | string[]) {
    const ids = [id].flat()
    const chats = await this.chats.findByForms(ids)
    const deleted = await this.forms.deleteTrashed(ids)
    // A form that was restored in the meantime keeps its chats.
    const kept = new Set((await this.chats.findByForms(ids)).map(({ id }) => id))
    for (const { id, ...owner } of chats) {
      if (!kept.has(id)) await deleteAgentFiles({ ...owner, chatId: id })
    }
    return deleted
  }

  createField(id: string, field: FormField) {
    return this.forms.createField(id, field)
  }

  updateField({ formId, fieldId, updates }: UpdateFieldOptions) {
    return this.forms.updateField(formId, fieldId, updates)
  }

  deleteField(id: string, fieldId: string) {
    return this.forms.deleteField(id, fieldId)
  }

  async checkQuota(teamId: string, formLimit: number): Promise<boolean> {
    const count = await this.countAll(teamId)

    if (formLimit !== -1 && count >= formLimit) {
      throw new BadRequestException({
        code: 'FORM_QUOTA_EXCEED',
        message: 'The form quota exceeds, new forms are no longer accepted'
      })
    }

    return true
  }

  async findPublicFormMetadata(formId: string) {
    const form = await this.findById(formId)
    if (!form?.publishedAt || isPublicFormClosed(form) || form.settings.requirePassword) return

    const { metaTitle, metaDescription, metaOGImageUrl } = form.settings
    return {
      title: metaTitle?.trim() || form.name?.trim() || 'HeyForm',
      description: metaDescription?.trim(),
      image: metaOGImageUrl?.trim()
    }
  }

  // `unlocked`: the respondent has entered the form's password
  public async findPublicForm(
    formId: string,
    unlocked = false
  ): Promise<Record<string, any> | undefined> {
    const form = await this.findById(formId)

    const settings = form?.settings
    if (isPublicFormClosed(form)) {
      return {
        id: formId,
        suspended: form?.suspended,
        teamId: form?.teamId,
        projectId: form?.projectId,
        memberId: form?.memberId,
        name: form?.name,
        interactiveMode: form?.interactiveMode,
        kind: form?.kind,
        fields: [],
        hiddenFields: [],
        settings: {
          active: false,
          languages: getTranslationTargetLanguages(settings),
          ...pickObject(settings || {}, [
            'locale',
            'sourceLanguage',
            'enableClosedMessage',
            'closedFormTitle',
            'closedFormDescription'
          ])
        },
        translations: getClosedFormTranslations(mapToObject(form?.translations), settings),
        themeSettings: form?.themeSettings
      }
    }

    // Only what the password page needs, until the password is checked
    if (settings.requirePassword && !unlocked) {
      return {
        ...pickObject(form, [
          'id',
          'teamId',
          'projectId',
          'memberId',
          'name',
          'interactiveMode',
          'kind'
        ]),
        fields: [],
        hiddenFields: [],
        settings: {
          active: true,
          requirePassword: true,
          languages: getTranslationTargetLanguages(settings),
          ...pickObject(settings, ['locale', 'sourceLanguage'])
        },
        themeSettings: form.themeSettings
      }
    }

    const masked: Record<string, any> = pickObject(form, [
      'id',
      'teamId',
      'projectId',
      'memberId',
      'nameSchema',
      'name',
      'interactiveMode',
      'kind',
      'hiddenFields',
      'logics',
      'variables',
      'themeSettings',
      'stripeAccount'
    ])

    //!!! Do not disclose form password to the front end
    masked.settings = pickObject(form.settings, [
      'active',
      'metaTitle',
      'enableTimeLimit',
      'timeLimit',
      'captchaKind',
      'requirePassword',
      'enableProgress',
      'enableQuestionList',
      'enableNavigationArrows',
      'enableAutoAdvance',
      'enableSubmitButtonText',
      'enableLanguageSwitcher',
      'openLinksInNewTab',
      'locale',
      'sourceLanguage',
      'enableClosedMessage',
      'closedFormTitle',
      'closedFormDescription'
    ])

    const submitButtonText = getSubmitButtonText(form.settings)
    if (submitButtonText) {
      masked.settings.submitButtonText = submitButtonText
    }

    masked.settings.languages = getTranslationTargetLanguages(form.settings)

    masked.fields = form.fields.map(field => {
      //!!! Do not disclose scope and other information to the front end
      if (field.properties) {
        field.properties.score = undefined

        if (field.properties.choices) {
          field.properties.choices = field.properties.choices.map(choice => {
            choice.score = undefined
            choice.isExpected = undefined
            return choice
          })
        }
      }

      return field
    })
    // Only what translates the published text: translations are written against drafts
    masked.translations = getPublicTranslations(
      mapToObject(form.translations),
      form.fields,
      form.settings
    )

    const team = await this.teamService.findById(form.teamId)

    masked.settings.removeBranding = team.removeBranding

    if (form.settings?.captchaKind === CaptchaKindEnum.GOOGLE_RECAPTCHA) {
      masked.settings.googleRecaptchaKey = GOOGLE_RECAPTCHA_KEY
    }

    return masked
  }

  public async *streamMissingTranslations(
    formId: string,
    userId: string,
    signal: AbortSignal
  ): AsyncGenerator<{
    language: string
    fieldId: string
    key: string
    itemId?: string
    source: string
    value: string
  }> {
    signal.throwIfAborted()
    const form = await this.findById(formId)
    if (!form) throw new NotFoundException('Form not found')
    const source = getFormTranslationSource(getLatestFormFields(form), form.settings)
    const translations = mapToObject(form.translations)
    const pending = getTranslationTargetLanguages(form.settings)
      .map(language => ({
        language,
        cells: translationCells(getPendingTranslations(source, translations[language], true))
      }))
      .filter(({ cells }) => cells.length)
    if (!pending.length) return
    const model = await this.aiModelService.getModel(form.teamId, 'translations')

    signal.throwIfAborted()
    const languages = pending.map(({ language }) => language)
    await this.reserveTranslations(form.teamId, userId, languages)
    for (const { language, cells } of pending) {
      const createWrite = createConditionalTranslationWriter(translations[language])
      const results = streamTranslationCells(model, language, cells, signal)
      for await (const { id, value, ...cell } of results) {
        signal.throwIfAborted()
        const stored = toStoredTranslation(cell.key, value)
        if (isMissingTranslation(cell.key, stored)) throw new Error('Empty translated text')
        const write = createWrite({ ...cell, id, value: stored })
        if (!write) throw new Error('Invalid translation path')
        const result = await this.applyTranslationWrite(formId, language, write)
        if (!result.acknowledged) throw new Error('Translation write was not acknowledged')
        signal.throwIfAborted()
        if (result.matchedCount) {
          yield {
            language,
            fieldId: id,
            ...cell,
            value: Array.isArray(stored) ? htmlUtils.serialize(stored) : String(stored)
          }
        }
      }
    }
  }

  public async addTranslateQueue(
    formId: string,
    teamId: string,
    userId: string,
    languages: string[],
    missingOnly = false
  ) {
    const reserved = await this.reserveTranslations(teamId, userId, languages)
    await this.queueTranslations(formId, reserved, missingOnly)
  }

  // Spends the translation budget for these languages, throwing when it is used up, and returns
  // the languages to translate. Publishing reserves before it saves, so a form over budget isn't
  // published, and queues after, so the job reads the new fields.
  public async reserveTranslations(
    teamId: string,
    userId: string,
    languages: string[]
  ): Promise<string[]> {
    const normalizedLanguages = normalizeTranslationLanguages(languages)

    if (normalizedLanguages.length < 1) {
      return []
    }

    // Count billed translation jobs rather than mutation calls. The user-wide budget prevents
    // bypassing the workspace budget by creating additional workspaces.
    await this.redisService.throttler(
      `translate:user:${userId}`,
      50,
      '1h',
      normalizedLanguages.length
    )
    await this.redisService.throttler(
      `translate:team:${teamId}`,
      50,
      '1h',
      normalizedLanguages.length
    )

    return normalizedLanguages
  }

  public async queueTranslations(formId: string, languages: string[], missingOnly = false) {
    await Promise.all(
      languages.map(language =>
        this.translateFormQueue.add(
          {
            formId,
            language,
            missingOnly
          },
          {
            jobId: `translate:${formId}:${language}${missingOnly ? ':missing' : ''}`,
            removeOnFail: true
          }
        )
      )
    )
  }
}
