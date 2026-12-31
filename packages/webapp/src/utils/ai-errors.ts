import { AGENT_FILES } from '@heyform-inc/shared-types-enums'
import { t } from 'i18next'

const messages = new Map([
  ['Unknown AI provider', 'aiErrors.unknownProvider'],
  ["The saved AI provider key can't be read. Enter it again.", 'aiErrors.unreadableKey'],
  ['Enter a valid base URL', 'aiErrors.invalidBaseUrl'],
  ['Choose an AI model in the workspace settings first', 'aiErrors.chooseModel'],
  ["This model isn't available anymore. Choose another one.", 'aiErrors.modelUnavailable'],
  ['Enter an API key', 'settings.aiModels.apiKeyRequired'],
  ['Enter the API key again for the new address', 'aiErrors.reenterKey'],
  ['This key has no models that HeyForm can use', 'aiErrors.noUsableModels'],
  ['Connect this AI provider first', 'aiErrors.connectProvider'],
  ['This address has no list of models', 'aiErrors.noModelList'],
  ["This provider can't be reached right now", 'aiErrors.providerUnavailable'],
  ["Unsplash can't be searched right now. Try again later.", 'aiErrors.photosUnavailable'],
  ["The image can't be saved. Try again later.", 'aiErrors.imageNotSaved'],
  ['A chat needs a title', 'agent.rename.required'],
  ['Chat not found', 'aiErrors.chatNotFound'],
  ['There is no reply to write again', 'aiErrors.noReply'],
  ["This reply changed something, so it can't be written again", 'aiErrors.replyChanged'],
  ['Invalid approvals', 'aiErrors.invalidApprovals'],
  ['There is no change waiting for approval', 'aiErrors.noPendingChange'],
  ['This chat is full. Please start a new one.', 'aiErrors.chatFull'],
  [
    'This is more than the model can read at once. Start a new chat or choose a model that can read more.',
    'aiErrors.tooLong'
  ],
  ['Project not found', 'aiErrors.projectNotFound'],
  ["You don't have permission to change the workspace settings", 'aiErrors.settingsForbidden'],
  ["This model doesn't support tool calls", 'aiErrors.toolsUnsupported'],
  ['Outcome unknown. Do not repeat this change.', 'aiErrors.outcomeUnknown'],
  ['This reply reached its limit. Send a new message to continue.', 'aiErrors.replyLimit'],
  ['This change was already attempted', 'aiErrors.alreadyAttempted'],
  ['Limit of 10 additions per reply reached. Stop adding items.', 'aiErrors.additionLimit'],
  ['Question not found', 'aiErrors.questionNotFound'],
  [
    "This file can't be attached. Use images, PDFs, Word documents (.docx) or text files.",
    'agent.files.type'
  ],
  ["This file is damaged, or isn't what its name says", 'agent.files.damaged'],
  ['There is no text in this file', 'agent.files.noText'],
  ['There is too much text in this file', 'agent.files.tooMuchText'],
  ['The files in this message are too large together', 'agent.files.tooLargeTogether'],
  ["An attached file isn't available anymore. Attach it again.", 'agent.files.gone'],
  ["The attached files can't be read right now. Try again later.", 'agent.files.notReadable'],
  ["The file couldn't be saved. Try again later.", 'agent.files.notSaved']
])

function translateReason(message: string) {
  const key = messages.get(message)
  if (key) return t(key)

  const status = /^The provider answered with status (\d+)$/.exec(message)
  return status ? t('aiErrors.providerStatus', { status: status[1] }) : message
}

// Only translate known server messages. Providers can supply their own explanations.
export function translateAIError(message: string): string {
  const length = /^Messages must be 1-(\d+) characters$/.exec(message)
  if (length) return t('aiErrors.messageLength', { max: length[1] })

  const check = /^This model didn't work: (.+)$/s.exec(message)
  if (check) return t('aiErrors.modelFailed', { reason: translateReason(check[1]) })

  const model = /^(.+?) returned an error: (.+)$/s.exec(message)
  if (model) return t('aiErrors.modelError', { model: model[1], reason: translateReason(model[2]) })

  const retry = /^(.+) returned an error\. Try again or choose another model\.$/.exec(message)
  if (retry) return t('aiErrors.retryModel', { model: retry[1] })

  const image = /^(.+) (?:refused this image|returned an error)\. (Describe|Try again later)/.exec(
    message
  )
  if (image) {
    const key = image[2] === 'Describe' ? 'imageRefused' : 'imageFailed'
    return t(`aiErrors.${key}`, { model: image[1] })
  }

  const limit = /^One reply can make up to (\d+) images/.exec(message)
  if (limit) return t('aiErrors.imageLimit', { max: limit[1] })

  if (message === 'File too large')
    return t('agent.files.tooLarge', { max: AGENT_FILES.maxSize / 1024 / 1024 })

  const unreadable = /^(.+) can't read (images|PDFs)\. Choose another model or remove them\.$/.exec(
    message
  )
  if (unreadable)
    return t(`agent.files.cannotRead.${unreadable[2].toLowerCase()}`, { model: unreadable[1] })

  return translateReason(message)
}

// Form.Simple and the alert and prompt dialogs display the rejected error's message.
export function rethrowAIError(error: Error): never {
  const message = translateAIError(error.message)
  throw message === error.message ? error : new Error(message)
}
