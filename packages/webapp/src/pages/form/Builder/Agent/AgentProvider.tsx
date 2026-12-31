import { getTheme } from '@heyform-inc/form-renderer'
import {
  AgentBuilderTools,
  AgentImage,
  AgentPhoto,
  FormTheme
} from '@heyform-inc/shared-types-enums'
import { useMemoizedFn, useUnmount } from 'ahooks'
import { getToolName, isToolUIPart } from 'ai'
import { FC, ReactNode, createContext, useContext, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'

import { FormService, UnsplashService } from '@/services'
import { useParam } from '@/utils'
import { deepEqual } from '@heyform-inc/utils'

import { useToast } from '@/components'
import {
  type AgentChat,
  type AgentMessage,
  type BrowserTools,
  closeChat,
  openChat
} from '@/pages/workspace/Agent/chat'
import { useFormStore } from '@/store'

import { type ApplyEditAction, type IState, useStoreContext, useTrackBuilderSave } from '../store'
import { describeForm } from './describe'
import { type DisplaySettings, type Draft, displaySettings } from './draft'
import { applyEdit, isEdit } from './edits'
import { foundImages } from './images'
import { type Step, redoSteps, undoSteps } from './undo'

// What a reply changed in the form
interface Changes {
  steps: Step[]
  isUndone: boolean
}

interface BuilderAgentContext {
  // The chat in the panel: undefined until one was opened, and null for a new one
  chat?: AgentChat | null
  showChat: (chat: AgentChat | null) => void
  openFormChat: (chatId: string, messages?: AgentMessage[]) => AgentChat
  // By message ID
  changes: Record<string, Changes>
  toggleChanges: (messageId: string) => void
}

const Context = createContext<BuilderAgentContext>(null!)

export const useBuilderAgent = () => useContext(Context)

// Tools that change the form on the server
const SERVER_EDITS = ['rename_form', 'update_form_settings', 'publish_form']

const NONE: never[] = []

// The keys that differ in `to`
function changedKeys<T extends object>(from: T, to: T): Partial<T> {
  const keys = [...new Set([...Object.keys(from), ...Object.keys(to)])] as (keyof T)[]
  return Object.fromEntries(
    keys.filter(key => !deepEqual(from[key], to[key])).map(key => [key, to[key]])
  ) as Partial<T>
}

interface BuilderAgentProviderProps {
  // The state as it is now, also between two renders
  getState: () => IState
  children: ReactNode
}

// Runs the agent's tools on the form that is open. It belongs to the builder and not to the panel,
// so the agent carries on while the person looks at another view.
export const BuilderAgentProvider: FC<BuilderAgentProviderProps> = ({ getState, children }) => {
  const { t } = useTranslation()

  const { workspaceId } = useParam()
  const toast = useToast()
  const { dispatch } = useStoreContext()
  const trackSave = useTrackBuilderSave()

  const [chat, showChat] = useState<AgentChat | null>()
  const [changes, setChanges] = useState<Record<string, Changes>>({})
  const opened = useRef(new Set<AgentChat>())
  const pending = useRef(Promise.resolve())
  const refreshed = useRef(new Set<string>())
  const isGone = useRef(false)

  // Another form may be open by the time something is saved
  function getForm() {
    const { form } = useFormStore.getState()
    return form?.id === getState().formId ? form : undefined
  }

  function readDraft(): Draft {
    const { fields, logics = NONE, variables = NONE, hiddenFields = NONE } = getState()
    const form = getForm()
    return {
      fields,
      logics,
      variables: variables ?? NONE,
      hiddenFields,
      theme: getTheme(form?.themeSettings?.theme),
      settings: displaySettings(form?.settings)
    }
  }

  // Shows a change of the theme or settings at once and saves it after the ones before it
  function save(show: () => void, request: () => Promise<unknown>, revert: () => void) {
    show()
    const before = pending.current
    pending.current = trackSave(async () => {
      await before
      try {
        await request()
      } catch (error) {
        revert()
        toast({
          title: t('components.error.title'),
          message: error instanceof Error ? error.message : undefined
        })
      }
    })
  }

  // The Design view can have changes that aren't saved yet, which stay as they are
  function showTheme(change: Partial<FormTheme>) {
    const { themeSettings, updateForm, updateThemeSettings } = useFormStore.getState()
    const form = getForm()
    if (!form) return
    const patched = (theme?: FormTheme) => ({ ...getTheme(theme), ...change })
    updateForm({
      themeSettings: { ...form.themeSettings, theme: patched(form.themeSettings?.theme) }
    })
    updateThemeSettings({ theme: patched(themeSettings?.theme) })
  }

  function saveTheme(from: FormTheme, to: FormTheme) {
    const { logo, favicon } = getForm()?.themeSettings ?? {}
    save(
      () => showTheme(changedKeys(from, to)),
      () => {
        const form = getForm()
        const theme = form ? getTheme(form.themeSettings?.theme) : to
        return FormService.updateTheme({ formId: getState().formId, theme, logo, favicon })
      },
      () => showTheme(changedKeys(to, from))
    )
  }

  function saveSettings(from: DisplaySettings, to: DisplaySettings) {
    const { updateSettings } = useFormStore.getState()
    const change = changedKeys(from, to)
    save(
      () => updateSettings(change),
      () => FormService.update(getState().formId, change),
      () => getForm() && updateSettings(changedKeys(to, from))
    )
  }

  function write(from: Draft, to: Draft, selectId?: string) {
    const payload: ApplyEditAction['payload'] = { selectId }
    if (to.fields !== from.fields) payload.fields = to.fields
    if (to.logics !== from.logics) payload.logics = to.logics
    if (to.variables !== from.variables) payload.variables = to.variables
    if (to.hiddenFields !== from.hiddenFields) payload.hiddenFields = to.hiddenFields

    dispatch({ type: 'applyEdit', payload })
    if (!deepEqual(from.theme, to.theme)) saveTheme(from.theme, to.theme)
    if (!deepEqual(from.settings, to.settings)) saveSettings(from.settings, to.settings)
  }

  const run = useMemoizedFn((name: string, input: unknown, messages: AgentMessage[]) => {
    const before = readDraft()
    const state = getState()

    if (!isEdit(name)) {
      const form = getForm()
      return describeForm(
        before,
        {
          name: form?.name,
          language: form?.settings?.sourceLanguage || form?.settings?.locale || state.locale,
          isPublished: form?.settings?.active,
          hasUnpublishedChanges: form?.canPublish,
          selectedId: state.currentId,
          isStripeConnected: !!form?.stripeAccount?.accountId
        },
        (input as AgentBuilderTools['read_form']).questionIds
      )
    }

    const images = foundImages(messages)
    const placed = new Set<AgentPhoto | AgentImage>()
    const { draft, output, selectId } = applyEdit(before, name, input, id => {
      const image = images.get(id)
      if (!image)
        throw new Error(`There is no image "${id}". Use the ID of one you found or generated.`)
      placed.add(image)
      return image.url
    })
    // Someone who is working in another view keeps the question they were at
    write(before, draft, state.activeTabName === 'agent' ? selectId : undefined)
    // Unsplash wants to know which photos are used
    placed.forEach(image => {
      if ('downloadUrl' in image) UnsplashService.trackDownload(image.downloadUrl).catch(() => {})
    })
    const step = { before, after: readDraft() }
    const messageId = messages[messages.length - 1].id

    if (!deepEqual(step.before, step.after)) {
      setChanges(all => ({
        ...all,
        [messageId]: { steps: [...(all[messageId]?.steps ?? []), step], isUndone: false }
      }))
    }
    return output
  })

  const refresh = useMemoizedFn(async ({ parts }: AgentMessage) => {
    const edits = parts
      .filter(isToolUIPart)
      .filter(
        part =>
          part.state === 'output-available' &&
          SERVER_EDITS.includes(getToolName(part)) &&
          !refreshed.current.has(part.toolCallId)
      )
    if (edits.length === 0) return
    edits.forEach(({ toolCallId }) => refreshed.current.add(toolCallId))

    try {
      await pending.current
      // Publishing advances the version, so later saves must send the new one
      const { name, settings, canPublish, version } = await FormService.detail(getState().formId)
      if (getForm()) useFormStore.getState().updateForm({ name, settings, canPublish, version })
    } catch {
      // The change is saved. It shows when the form is opened again.
    }
  })

  const whenSaved = useMemoizedFn(async () => {
    const isSaving = () => getState().isSyncing || !!getState().pendingSaves
    while (isSaving()) await new Promise(resolve => setTimeout(resolve, 50))
    if (getState().hasSyncFailed) throw new Error(t('agent.builder.notSaved'))
  })

  const [tools] = useState<BrowserTools>(() => ({
    has: name => name === 'read_form' || isEdit(name),
    run,
    onFinish: refresh,
    whenSaved
  }))

  const openFormChat = useMemoizedFn((chatId: string, messages?: AgentMessage[]) => {
    const chat = openChat(workspaceId, chatId, messages, tools)
    opened.current.add(chat)
    // A new chat first uploads its files, and the builder may be closed by then
    if (isGone.current) closeChat(chat)
    return chat
  })

  const toggleChanges = useMemoizedFn((messageId: string) => {
    const { steps, isUndone } = changes[messageId]
    const current = readDraft()
    write(current, (isUndone ? redoSteps : undoSteps)(steps, current))
    setChanges(all => ({ ...all, [messageId]: { steps, isUndone: !isUndone } }))
  })

  // There is no form left to work on
  useUnmount(() => {
    isGone.current = true
    opened.current.forEach(chat => closeChat(chat))
  })

  return (
    <Context.Provider value={{ chat, showChat, openFormChat, changes, toggleChanges }}>
      {children}
    </Context.Provider>
  )
}
