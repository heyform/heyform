import { CaptchaKindEnum, FormField, FormStatusEnum } from '@heyform-inc/shared-types-enums'
import { InjectQueue } from '@nestjs/bull'
import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common'
import { InjectModel } from '@nestjs/mongoose'
import { Queue } from 'bull'
import { Model } from 'mongoose'
import { OpenAI } from 'openai'

import { RedisService } from './redis.service'
import { TeamService } from './team.service'
import { GOOGLE_RECAPTCHA_KEY, OPENAI_API_KEY, OPENAI_BASE_URL } from '@environments'
import { getFormTranslationSource, htmlUtils } from '@heyform-inc/answer-utils'
import { helper, pickObject, timestamp } from '@heyform-inc/utils'
import { FormModel } from '@model'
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
  literalSearchRegex,
  mapToObject,
  normalizeTranslationLanguages,
  toStoredTranslation
} from '@utils'
import { getUpdateQuery } from '@utils'

import { streamTranslationCells, translationCells } from './translation-stream'

interface UpdateFiledOptions {
  formId: string
  fieldId: string
  updates: Record<string, any>
}

function translationPath(language: string, path: string[]) {
  return ['translations', language, ...path].join('.')
}

@Injectable()
export class FormService {
  constructor(
    @InjectModel(FormModel.name)
    private readonly formModel: Model<FormModel>,
    private readonly teamService: TeamService,
    @InjectQueue('TranslateFormQueue')
    private readonly translateFormQueue: Queue,
    private readonly redisService: RedisService
  ) {}

  async findById(id: string): Promise<FormModel | null> {
    return this.formModel.findById(id)
  }

  async findByIdInTeam(id: string, teamId: string) {
    return this.formModel.findOne({
      _id: id,
      teamId
    })
  }

  async findAllInTeam(teamId: string | string[]): Promise<FormModel[]> {
    const conditions: any = {
      teamId
    }

    if (helper.isValidArray(teamId)) {
      conditions.teamId = {
        $in: teamId
      }
    }

    return this.formModel.find(conditions)
  }

  async findAllInProject(projectId: string): Promise<FormModel[]> {
    return this.formModel.find({ projectId })
  }

  async findRecentInTeam(
    teamId: string,
    projectIds: string[],
    limit = 10,
    status = FormStatusEnum.NORMAL
  ): Promise<FormModel[]> {
    // A member of the workspace who belongs to no project may see none of its forms. Matching on an
    // empty `$in` would otherwise drop the filter and return every form in the team.
    if (helper.isEmpty(projectIds)) {
      return []
    }

    const conditions: Record<string, any> = {
      teamId,
      status,
      projectId: {
        $in: projectIds
      }
    }

    return this.formModel
      .find(conditions)
      .sort({
        updatedAt: -1
      })
      .limit(limit)
  }

  async searchInTeam(teamId: string, projectIds: string[], keyword: string): Promise<FormModel[]> {
    // Same as findRecentInTeam: an empty project list must match nothing, not everything.
    if (helper.isEmpty(projectIds)) {
      return []
    }

    const conditions: Record<string, any> = {
      teamId,
      projectId: {
        $in: projectIds
      },
      name: literalSearchRegex(keyword)
    }

    return this.formModel.find(conditions).sort({
      updatedAt: -1
    })
  }

  async findAllInTrash(): Promise<FormModel[]> {
    return this.formModel.find({
      retentionAt: {
        $lte: timestamp(),
        $gt: 0
      },
      status: FormStatusEnum.TRASH
    })
  }

  async findAll(
    projectId: string | string[],
    status: FormStatusEnum,
    keyword?: string
  ): Promise<FormModel[]> {
    const conditions: any = {
      projectId,
      status
    }

    if (helper.isValidArray(projectId)) {
      conditions.projectId = {
        $in: projectId
      }
    }

    if (keyword) {
      conditions.name = literalSearchRegex(keyword)
    }

    return this.formModel.find(conditions).sort({
      updatedAt: -1
    })
  }

  async findAllByIds(ids: string[]): Promise<FormModel[]> {
    return this.formModel.find({ _id: { $in: ids } })
  }

  public async countMaps(projectIds: string[]): Promise<any> {
    return this.formModel
      .aggregate<FormModel>([
        { $match: { projectId: { $in: projectIds } } },
        { $group: { _id: `$projectId`, count: { $sum: 1 } } }
      ])
      .exec()
  }

  async _internalCountAll() {
    return this.formModel.countDocuments({})
  }

  async countAll(teamId: string): Promise<number> {
    return this.formModel.countDocuments({
      teamId
    })
  }

  async countAllInTeams(teamIds: string[]): Promise<any> {
    return this.formModel
      .aggregate<FormModel>([
        {
          $match: {
            teamId: {
              $in: teamIds
            }
          }
        },
        {
          $group: {
            _id: `$teamId`,
            count: {
              $sum: 1
            }
          }
        }
      ])
      .exec()
  }

  public async create(form: FormModel | any): Promise<string> {
    const result = await this.formModel.create(form)
    return result.id
  }

  public async update(
    formId: string,
    updates: Record<string, any>,
    conditions?: Record<string, any>
  ): Promise<boolean> {
    const result = await this.formModel.updateOne(
      {
        _id: formId,
        ...conditions
      },
      updates
    )
    return result.acknowledged
  }

  updateSettings(
    formId: string,
    settings: Partial<FormModel['settings']>,
    name?: string,
    removeLanguages?: string[]
  ) {
    const updates: Record<string, any> = Object.fromEntries(
      Object.entries(settings).map(([key, value]) => [`settings.${key}`, value])
    )
    if (name !== undefined) updates.name = name
    if (removeLanguages) updates.$pull = { 'settings.languages': { $in: removeLanguages } }
    return this.update(formId, updates)
  }

  updateThemeSettings(formId: string, settings: Partial<FormModel['themeSettings']>) {
    return this.update(
      formId,
      Object.fromEntries(
        Object.entries(settings).map(([key, value]) => [`themeSettings.${key}`, value])
      )
    )
  }

  moveToTrash(formId: string | string[], retentionAt?: number) {
    const updates = {
      'settings.active': false,
      status: FormStatusEnum.TRASH,
      ...(retentionAt === undefined ? {} : { retentionAt })
    }
    return Array.isArray(formId) ? this.updateMany(formId, updates) : this.update(formId, updates)
  }

  restoreFromTrash(formId: string) {
    return this.update(formId, {
      retentionAt: -1,
      status: FormStatusEnum.NORMAL,
      'settings.active': false
    })
  }

  revokeStripeAccount(formId: string) {
    return this.update(formId, { $unset: { stripeAccount: 1 } })
  }

  publish(
    formId: string,
    form: FormModel,
    draft: Pick<FormModel, 'fields' | 'logics' | 'version' | 'fieldsUpdatedAt'>
  ) {
    const outdated = getOutdatedTranslationUpdates(
      form.fields,
      draft.fields,
      mapToObject(form.translations)
    )
    return this.update(formId, {
      ...draft,
      draftLogics: draft.logics,
      _drafts: JSON.stringify(draft.fields),
      ...(!form.publishedAt ? { publishedAt: draft.fieldsUpdatedAt } : {}),
      'settings.active': true,
      ...Object.fromEntries(
        outdated.map(({ language, path, value }) => [translationPath(language, path), value])
      )
    })
  }

  async saveTranslations(
    formId: string,
    language: string,
    existing: Record<string, unknown> | undefined,
    strings: TranslatedString[]
  ) {
    const resets = getTranslationPathResets(existing, strings)
    for (const { path, value } of resets) {
      const key = translationPath(language, path)
      await this.update(formId, { [key]: {} }, { [key]: value })
    }
    const changes = getTranslationChanges(applyTranslationPathResets(existing, resets), strings)
    return this.update(
      formId,
      Object.fromEntries(changes.map(({ path, value }) => [translationPath(language, path), value]))
    )
  }

  applyTranslationWrite(formId: string, language: string, write: ConditionalTranslationWrite) {
    const conditions: Record<string, unknown> = { _id: formId }
    const updates: Record<string, unknown> = {}
    const comparisons = []
    for (const { path, value, expected } of write) {
      const key = translationPath(language, path)
      updates[key] = value
      if (expected === undefined) conditions[key] = { $exists: false }
      else comparisons.push({ $eq: [`$${key}`, { $literal: expected }] })
    }
    if (comparisons.length) conditions.$expr = { $and: comparisons }
    return this.formModel.updateOne(conditions, updates)
  }

  public async migrateLegacyPassword(
    formId: string,
    legacyPassword: string,
    hashedPassword: string
  ): Promise<boolean> {
    const result = await this.formModel.updateOne(
      { _id: formId, 'settings.password': legacyPassword },
      { $set: { 'settings.password': hashedPassword } }
    )

    return result.modifiedCount === 1
  }

  public async updateMany(formIds: string[], updates: Record<string, any>): Promise<boolean> {
    const result = await this.formModel.updateMany(
      {
        _id: {
          $in: formIds
        }
      },
      updates
    )
    return result.acknowledged
  }

  public async delete(formId: string | string[]): Promise<boolean> {
    let result: any

    if (helper.isValidArray(formId)) {
      result = await this.formModel.deleteMany({
        _id: {
          $in: formId as string[]
        },
        status: FormStatusEnum.TRASH
      })
    } else {
      result = await this.formModel.deleteOne({
        _id: formId as string,
        status: FormStatusEnum.TRASH
      })
    }

    return (result.deletedCount ?? 0) > 0
  }

  public async createField(formId: string, field: FormField): Promise<boolean> {
    const result = await this.formModel.updateOne(
      {
        _id: formId
      },
      {
        $push: {
          fields: field
        }
      }
    )
    return result.acknowledged
  }

  public async updateField({ formId, fieldId, updates }: UpdateFiledOptions): Promise<boolean> {
    const result = await this.formModel.updateOne(
      {
        _id: formId,
        'fields.id': fieldId
      },
      {
        $set: getUpdateQuery(updates, 'fields.$')
      }
    )
    return result.acknowledged
  }

  public async deleteField(formId: string, fieldId: string): Promise<boolean> {
    const result = await this.formModel.updateOne(
      {
        _id: formId
      },
      {
        $pull: {
          fields: {
            id: fieldId
          }
        }
      },
      {
        // @ts-ignore
        safe: true,
        multi: true
      }
    )
    return result.acknowledged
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

  public async findPublicForm(formId: string): Promise<Record<string, any> | undefined> {
    const form = await this.findById(formId)

    if (!form || !form.settings.active) {
      return {
        id: formId,
        teamId: form?.teamId,
        projectId: form?.projectId,
        memberId: form?.memberId,
        name: form?.name,
        fields: [],
        hiddenFields: [],
        settings: {
          active: false,
          languages: getTranslationTargetLanguages(form?.settings),
          ...pickObject(form?.settings || {}, [
            'locale',
            'sourceLanguage',
            'enableClosedMessage',
            'closedFormTitle',
            'closedFormDescription'
          ])
        },
        translations: getClosedFormTranslations(mapToObject(form?.translations), form?.settings),
        themeSettings: form?.themeSettings
      }
    }

    const now = timestamp()
    if (
      form.settings.enableExpirationDate &&
      (now < form.settings.enabledAt ||
        (now > form.settings.closedAt && form.settings.closedAt > 0))
    ) {
      return {
        id: formId,
        teamId: form.teamId,
        projectId: form.projectId,
        memberId: form.memberId,
        name: form?.name,
        fields: [],
        hiddenFields: [],
        settings: {
          active: false,
          languages: getTranslationTargetLanguages(form?.settings),
          ...pickObject(form?.settings || {}, [
            'locale',
            'sourceLanguage',
            'enableClosedMessage',
            'closedFormTitle',
            'closedFormDescription'
          ])
        },
        translations: getClosedFormTranslations(mapToObject(form.translations), form.settings),
        themeSettings: form.themeSettings
      }
    }

    const masked: Record<string, any> = pickObject(form.toObject(), [
      ['_id', 'id'],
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
      'enableTimeLimit',
      'timeLimit',
      'captchaKind',
      'requirePassword',
      'enableProgress',
      'enableQuestionList',
      'enableNavigationArrows',
      'enableAutoAdvance',
      'enableLanguageSwitcher',
      'openLinksInNewTab',
      'locale',
      'sourceLanguage',
      'enableClosedMessage',
      'closedFormTitle',
      'closedFormDescription'
    ])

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
    if (helper.isEmpty(OPENAI_API_KEY)) {
      throw new BadRequestException('OpenAI API key is not configured')
    }

    signal.throwIfAborted()
    const languages = pending.map(({ language }) => language)
    await this.reserveTranslations(form.teamId, userId, languages)
    const client = new OpenAI({ apiKey: OPENAI_API_KEY, baseURL: OPENAI_BASE_URL })
    for (const { language, cells } of pending) {
      const createWrite = createConditionalTranslationWriter(translations[language])
      const results = streamTranslationCells(client, language, cells, signal)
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
