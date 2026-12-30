import { ActionEnum, CalculateEnum, ComparisonEnum, FieldKindEnum } from './enums/form'
import { FormSettings, FormTheme, Variable } from './form'

export interface AgentQuestionItem {
  id?: string
  label: string
}

export interface AgentQuestionInput {
  title?: string
  description?: string
  required?: boolean
  placeholder?: string
  choices?: (AgentQuestionItem & { limit?: number | null })[]
  allowMultiple?: boolean
  minChoices?: number | null
  maxChoices?: number | null
  allowOther?: boolean
  randomize?: boolean
  verticalAlignment?: boolean
  total?: number
  shape?: string
  leftLabel?: string
  centerLabel?: string
  rightLabel?: string
  dateFormat?: string
  allowTime?: boolean
  defaultCountryCode?: string
  buttonText?: string
  rows?: AgentQuestionItem[]
  columns?: AgentQuestionItem[]
  currency?: string
  price?: number
  redirectUrl?: string | null
  redirectDelay?: number
}

export interface AgentNewQuestion extends AgentQuestionInput {
  kind: FieldKindEnum
  // Those in a group
  questions?: AgentNewQuestion[]
}

export interface AgentQuestionChange extends AgentQuestionInput {
  id: string
  kind?: FieldKindEnum
}

export interface AgentPlace {
  after?: string
  before?: string
  groupId?: string
}

export interface AgentRule {
  comparison: ComparisonEnum
  value?: string | number | boolean | string[]
  action: ActionEnum
  goTo?: string
  variableId?: string
  operator?: CalculateEnum
  amount?: number | string
}

// The input of each tool the agent has for the form that is open in the builder. The server
// describes them to the model, and the web app runs them.
export interface AgentBuilderTools {
  read_form: { questionIds?: string[] }
  add_questions: AgentPlace & { questions: AgentNewQuestion[] }
  update_questions: { questions: AgentQuestionChange[] }
  move_questions: AgentPlace & { ids: string[] }
  delete_questions: { ids: string[] }
  set_logic: { questionId: string; next?: string | null; rules: AgentRule[] }
  update_variables: {
    set?: (Pick<Variable, 'name' | 'kind' | 'value'> & { id?: string })[]
    delete?: string[]
  }
  update_hidden_fields: { set?: { id?: string; name: string }[]; delete?: string[] }
  update_theme: Pick<
    FormTheme,
    | 'fontFamily'
    | 'questionTextColor'
    | 'answerTextColor'
    | 'buttonBackground'
    | 'buttonTextColor'
    | 'backgroundColor'
    | 'backgroundBrightness'
  > & { backgroundGradient?: { angle: number; colors: string[] } | null }
  update_display_settings: Pick<
    FormSettings,
    | 'enableProgress'
    | 'enableQuestionList'
    | 'enableNavigationArrows'
    | 'enableAutoAdvance'
    | 'enableLanguageSwitcher'
    | 'enableSubmitButtonText'
    | 'submitButtonText'
  >
}
