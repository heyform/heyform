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
  ['Question not found', 'aiErrors.questionNotFound']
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

  return translateReason(message)
}

// Form.Simple and the alert and prompt dialogs display the rejected error's message.
export function rethrowAIError(error: Error): never {
  const message = translateAIError(error.message)
  throw message === error.message ? error : new Error(message)
}
