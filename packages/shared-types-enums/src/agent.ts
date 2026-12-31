import {
  ActionEnum,
  CalculateEnum,
  ComparisonEnum,
  FieldKindEnum,
  FieldLayoutAlignEnum
} from './enums/form'
import { FormSettings, FormTheme, Variable } from './form'
import { UnsplashImage } from './unsplash'

// What the agent finds when it searches for photos. The model only gets to see what is on them. It
// places one by its ID, and the builder looks up the address here, so a model can't be talked into
// putting some other address in the form.
export interface AgentPhoto extends Omit<UnsplashImage, 'thumbUrl'> {
  description: string
}

export interface AgentPhotoSearch {
  searches: { query: string; photos: AgentPhoto[] }[]
}

// What the agent made. It places these by their ID too.
export interface AgentImage {
  id: string
  url: string
  prompt: string
}

export interface AgentImages {
  images: AgentImage[]
  failed?: { prompt: string; error: string }[]
}

export interface AgentQuestionImage {
  // Left out to change how the one that is there looks
  id?: string
  layout?: FieldLayoutAlignEnum
  brightness?: number
}

export interface AgentQuestionItem {
  id?: string
  label: string
}

export interface AgentQuestionInput {
  title?: string
  description?: string
  required?: boolean
  placeholder?: string
  image?: AgentQuestionImage | null
  choices?: (AgentQuestionItem & { limit?: number | null; image?: string | null })[]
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
  > & {
    backgroundGradient?: { angle: number; colors: string[] } | null
    backgroundImage?: string
  }
  update_display_settings: Pick<
    FormSettings,
    | 'enableProgress'
    | 'enableQuestionList'
    | 'enableNavigationArrows'
    | 'enableAutoAdvance'
    | 'enableLanguageSwitcher'
    | 'enableSubmitButtonText'
    | 'submitButtonText'
  > & { linkPreviewImage?: string | null }
}

// What people can attach to a message for the agent. The web app checks this before sending, and
// the server checks it again.
export const AGENT_FILES = {
  extensions: ['png', 'jpg', 'jpeg', 'webp', 'pdf', 'docx', 'txt', 'md', 'csv'],
  // In one message
  maxCount: 10,
  // In bytes, for one file
  maxSize: 10 * 1024 * 1024,
  // For all files a model gets at once. Gemini takes 20 MB, and they grow by a third as base64.
  maxTotalSize: 14 * 1024 * 1024
}
