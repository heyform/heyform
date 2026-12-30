import type { HiddenField, Logic, Variable } from '@heyform-inc/shared-types-enums'
import { createContext } from 'react'

import { deepEqual } from '@heyform-inc/utils'

import { FormFieldType } from '@/types'

import * as actions from './actions'

export type BuilderView = 'question' | 'design' | 'logic' | 'translations' | 'agent' | 'settings'

export interface IState {
  formId: string
  locale: string
  fields: FormFieldType[]

  version: number
  questions: Partial<FormFieldType>[]
  references: Partial<FormFieldType>[]

  currentId?: string

  parentId?: string

  currentField?: FormFieldType

  parentField?: FormFieldType

  logics?: Logic[]
  variables?: Variable[]
  selectedVariable?: Variable

  hiddenFields: HiddenField[]
  selectedHiddenField?: HiddenField

  activeTabName?: BuilderView
  activeDesignTabName?: string

  isSyncing?: boolean
  // The last save failed, and is tried again in a moment
  hasSyncFailed?: boolean
  pendingSaves?: number

  // Goes up when something other than its own editor changed the selected question, which then has
  // to show the new version
  fieldRevision?: number
}

export interface SetFieldsAction {
  type: 'setFields'
  payload: {
    fields: FormFieldType[]
  }
}

// What an edit of the agent, or undoing one, changes at once. Lists that are left out stay.
export interface ApplyEditAction {
  type: 'applyEdit'
  payload: Partial<Pick<IState, 'fields' | 'logics' | 'variables' | 'hiddenFields'>> & {
    selectId?: string
  }
}

export interface SelectFieldAction {
  type: 'selectField'
  payload: {
    id?: string
    parentId?: string
  }
}

export interface AddFieldAction {
  type: 'addField'
  payload: {
    field: FormFieldType
    parentId?: string
  }
}

export interface UpdateFieldAction {
  type: 'updateField'
  payload: {
    id: string
    updates: Partial<FormFieldType>
  }
}

export interface SetNextFieldAction {
  type: 'setNextField'
  payload: {
    fieldId: string
    nextFieldId?: string
  }
}

export interface UpdateNestFieldsAction {
  type: 'updateNestFields'
  payload: {
    id: string
    nestedFields: FormFieldType[]
  }
}

export interface DuplicateFieldAction {
  type: 'duplicateField'
  payload: {
    id: string
    parentId?: string
  }
}

export interface DeleteFieldAction {
  type: 'deleteField'
  payload: {
    id: string
    parentId?: string
  }
}

interface SetLogicAction {
  type: 'setLogic'
  payload: Logic
}

interface SetLogicsAction {
  type: 'setLogics'
  payload: Logic[]
}

export interface DeleteLogicAction {
  type: 'deleteLogic'
  payload: {
    fieldId: string
  }
}

export interface ClearLogicAction {
  type: 'cleanLogics'
  payload: any
}

interface AddVariableAction {
  type: 'addVariable'
  payload: Variable
}

export interface SelectVariableAction {
  type: 'selectVariable'
  payload: {
    variableId: string
  }
}

export interface UpdateVariableAction {
  type: 'updateVariable'
  payload: {
    id: string
    updates: Partial<Variable>
  }
}

export interface DeleteVariableAction {
  type: 'deleteVariable'
  payload: {
    id: string
  }
}

export interface SetActiveTabNameAction {
  type: 'setActiveTabName'
  payload: {
    activeTabName: BuilderView
  }
}

export interface SetActiveDesignTabNameAction {
  type: 'setActiveDesignTabName'
  payload: {
    activeDesignTabName: string
  }
}

export interface CreateHiddenFieldAction {
  type: 'createHiddenField'
  payload: HiddenField
}

export interface SelectHiddenFieldAction {
  type: 'selectHiddenField'
  payload: {
    hiddenFieldId: string
  }
}

export interface EditHiddenFieldAction {
  type: 'editHiddenField'
  payload: HiddenField
}

export interface DeleteHiddenFieldAction {
  type: 'deleteHiddenField'
  payload: Pick<HiddenField, 'id'>
}

export interface SetSyncingAction {
  type: 'setSyncing'
  payload: {
    isSyncing: boolean
    hasFailed?: boolean
  }
}

interface TrackSaveAction {
  type: 'trackSave'
  payload: 1 | -1
}

export interface IContext {
  state: IState
  dispatch: (action: IAction) => void
}

export const StoreContext = createContext<IContext>({
  state: {} as IState,
  dispatch: () => {}
})

export type IAction =
  | SetFieldsAction
  | ApplyEditAction
  | SelectFieldAction
  | AddFieldAction
  | UpdateFieldAction
  | SetNextFieldAction
  | UpdateNestFieldsAction
  | DuplicateFieldAction
  | DeleteFieldAction
  | SelectVariableAction
  | AddVariableAction
  | UpdateVariableAction
  | DeleteVariableAction
  | SetLogicAction
  | SetLogicsAction
  | DeleteLogicAction
  | ClearLogicAction
  | SetActiveTabNameAction
  | SetActiveDesignTabNameAction
  | CreateHiddenFieldAction
  | SelectHiddenFieldAction
  | EditHiddenFieldAction
  | DeleteHiddenFieldAction
  | SetSyncingAction
  | TrackSaveAction

const SYNC_ACTIONS = [
  'setFields',
  'addField',
  'updateField',
  'setNextField',
  'updateNestFields',
  'duplicateField',
  'deleteField',
  'setLogic',
  'setLogics',
  'deleteLogic',
  'cleanLogics'
]

function handleAction(state: IState, action: IAction): IState {
  const result: IState = (actions as Any)[action.type](state, action.payload as unknown as Any)

  if (deepEqual(result, state)) {
    return state
  }

  if (SYNC_ACTIONS.includes(action.type)) {
    result.version += 1
  }

  return result
}

export const storeReducer = (state: IState, action: IAction) => {
  switch (action.type) {
    case 'setFields':
    case 'applyEdit':
    case 'selectField':
    case 'addField':
    case 'updateField':
    case 'setNextField':
    case 'updateNestFields':
    case 'duplicateField':
    case 'deleteField':
    case 'setLogic':
    case 'setLogics':
    case 'deleteLogic':
    case 'cleanLogics':
    case 'selectVariable':
    case 'addVariable':
    case 'updateVariable':
    case 'deleteVariable':
    case 'setActiveTabName':
    case 'setActiveDesignTabName':
    case 'createHiddenField':
    case 'selectHiddenField':
    case 'editHiddenField':
    case 'deleteHiddenField':
    case 'setSyncing':
      return handleAction(state, action)

    case 'trackSave':
      return { ...state, pendingSaves: (state.pendingSaves ?? 0) + action.payload }

    default:
      console.warn(`Unknown action type: ${(action as unknown as Any).type}`)
      return state
  }
}
