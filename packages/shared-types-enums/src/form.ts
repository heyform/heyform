import type {
  ActionEnum,
  CalculateEnum,
  CaptchaKindEnum,
  ChoiceBadgeEnum,
  ComparisonEnum,
  FieldKindEnum,
  FieldLayoutAlignEnum,
  FormKindEnum,
  FormStatusEnum,
  InteractiveModeEnum,
  TextValidationTypeEnum
} from './enums/form'

export interface FormSettings {
  captchaKind?: CaptchaKindEnum
  active?: boolean
  enableExpirationDate?: boolean
  expirationTimeZone?: string
  enabledAt?: number
  closedAt?: number
  enableTimeLimit?: boolean
  timeLimit?: number
  published?: boolean
  allowArchive?: boolean
  filterSpam?: boolean
  generatePseudonymId?: boolean
  password?: string
  requirePassword?: boolean
  // Move to "Thank You" settings
  redirectUrl?: string
  redirectOnCompletion?: boolean
  customDomain?: string
  removeBranding?: boolean
  enableQuotaLimit?: boolean
  quotaLimit?: number
  enableIpLimit?: boolean
  ipLimitCount?: number
  ipLimitTime?: number
  ipLimitByDevice?: boolean
  displayIpAddress?: boolean
  enableProgress?: boolean

  // Email notification
  enableEmailNotification?: boolean
  notificationRecipients?: string[]
  notificationReplyToRespondent?: boolean
  notificationSubjectRespondent?: boolean
  notificationSkipOwner?: boolean

  // Translation
  locale?: string
  // Language the author confirmed for the form's original text.
  sourceLanguage?: string
  languages?: string[]
  // Lets respondents pick one of the form's languages from the form's header
  enableLanguageSwitcher?: boolean

  // Question navigation
  enableQuestionList?: boolean
  enableNavigationArrows?: boolean
  // Choosing a single answer moves on without a Next button
  enableAutoAdvance?: boolean
  enableSubmitButtonText?: boolean
  // The custom submit label stays saved when disabled
  submitButtonText?: string

  // Links
  openLinksInNewTab?: boolean

  // Metadata
  metaTitle?: string
  metaDescription?: string
  metaOGImageUrl?: string

  // Custom closed form message
  enableClosedMessage?: boolean
  closedFormTitle?: string
  closedFormDescription?: string
}

export interface Choice {
  id: string
  label: string

  // The label with its links, as HTML. Only set when it has any; `label` is always its plain text.
  labelHTML?: string

  // Picture choice
  image?: string
  icon?: {
    name: string
    color: string
    background: string
  }

  // HeySheet custom columns
  color?: string

  // Quiz
  score?: number
  isExpected?: boolean

  // Maximum number of responses for this choice, empty means unlimited
  limit?: number
}

export interface Column {
  id: string
  label: string
  type?: string
}

export interface Layout {
  mediaType?: 'image' | 'video'
  mediaUrl?: string
  backgroundColor?: string
  brightness?: number
  align?: FieldLayoutAlignEnum
}

export interface NumberPrice {
  type: 'number'
  value: number
}

export interface VariablePrice {
  type: 'variable'
  ref: string
}

export interface Property {
  // Short text, long text, number, email and website
  placeholder?: string

  // Statement
  showButton?: boolean
  buttonText?: string
  hideMarks?: boolean

  // Choice
  allowOther?: boolean
  // Lets a respondent choose "Other" without typing anything. Text is required when unset.
  allowBlankOther?: boolean
  allowMultiple?: boolean
  choices?: Choice[]
  randomize?: boolean
  other?: string
  badge?: ChoiceBadgeEnum // default is ChoiceBadgeEnum.LETTER
  verticalAlignment?: boolean

  // Only for group
  fields?: FormField[]

  // Rating
  shape?: string
  total?: number
  start?: number

  // Opinion Scale
  leftLabel?: string
  centerLabel?: string
  rightLabel?: string

  // PhoneNumber
  defaultCountryCode?: string

  // Payment
  currency?: string
  price?: NumberPrice | VariablePrice

  // Date
  format?: string
  // Allow input time
  allowTime?: boolean
  // Time
  timeFormat?: string
  use12Hours?: boolean

  // Data
  tableColumns?: Column[]
  matrixRows?: Column[]
  matrixColumns?: Column[]

  // Score
  score?: number

  // HeyForm Form Builder v2.0
  // Embed & Image
  sourceUrl?: string

  // Screen
  enableShareIcon?: boolean
  enableCompleteTime?: boolean

  // Thank You
  buttonLinkUrl?: string
  redirectUrl?: string
  redirectOnCompletion?: boolean
  redirectDelay?: number
  // Responses that reach this ending are not saved
  discardSubmission?: boolean
  // Widgets shown below the ending's text, each in a sandboxed frame
  enableEmbedUrl?: boolean
  embedUrl?: string
  embedUrlHeight?: number
  enableEmbedHtml?: boolean
  embedHtml?: string
  // Empty fits the frame to the widget's content
  embedHtmlHeight?: number
}

export interface Validation {
  required?: boolean
  min?: number
  max?: number
  matchExpected?: boolean
  rule?: TextValidationTypeEnum
  pattern?: string
  errorMessage?: string
}

export interface FormField {
  id: string
  // Unconditional destination, used when no conditional navigation rule matches.
  nextFieldId?: string
  title?: string | any[]
  description?: string | any[]
  kind: FieldKindEnum
  validations?: Validation
  properties?: Property

  // Label for short title
  label?: string

  layout?: Layout

  // HeyForm question number
  number?: number

  index?: number

  // HeySheet custom columns or embed blocks
  width?: number
  frozen?: boolean
  visible?: boolean

  hide?: boolean
}

export interface HiddenField {
  id: string
  name: string
}

export interface FormTheme {
  fontFamily?: string
  screenFontSize?: 'small' | 'normal' | 'large'
  fieldFontSize?: 'small' | 'normal' | 'large'
  questionTextColor?: string
  answerTextColor?: string
  buttonBackground?: string
  buttonTextColor?: string
  backgroundColor?: string
  backgroundImage?: string
  backgroundBrightness?: number
  logo?: string

  // Custom CSS
  customCSS?: string
}

export interface ThemeSettings {
  favicon?: string | null
  logo?: string
  theme?: FormTheme
}

export interface StripeAccount {
  accountId: string
  email: string
}

export interface FormModel {
  id: string
  teamId: string
  projectId: string
  memberId: string
  name: string
  interactiveMode: InteractiveModeEnum
  kind: FormKindEnum
  settings?: FormSettings
  fields?: FormField[]
  hiddenFields?: HiddenField[]
  fieldUpdateAt?: number
  logics?: Logic[]
  translations?: Record<string, Record<string, any>>
  variables?: Variable[]
  columns?: FormField[]
  stripeAccount?: StripeAccount
  submissionCount?: number
  themeSettings?: ThemeSettings
  retentionAt: number
  suspended?: boolean
  status: FormStatusEnum
  draft?: boolean
  // What each active page app needs on the form page, keyed by app id
  integrations?: Record<string, Record<string, string>>
  updatedAt: number
}

export interface ChoiceValue {
  value: string[]
  other: string
}

export interface FileUploadValue {
  filename: string
  key: string
  urlPrefix: string
  url: string
  size: number
}

export interface AddressValue {
  address1: string
  address2?: string
  city: string
  state: string
  zip: string
  country: string
}

export interface FullNameValue {
  firstName: string
  lastName: string
}

export interface DateRangeValue {
  start?: string
  end?: string
}

export interface ServerSidePaymentValue {
  amount: number
  currency: string
  applicationFeeAmount: number
  clientSecret: string
  // The PaymentIntent created for this answer, until the webhook confirms it
  pendingPaymentIntentId?: string
  // Save from webhook
  paymentIntentId: string
  billingDetails: {
    name: string
  }
  receiptUrl: string
}

export interface ClientSidePaymentValue {
  cardCvc: boolean
  cardExpiry: boolean
  cardNumber: boolean
  name: string
}

export type InputTableValue = Array<Record<string, string>>

export interface MatrixSelection {
  rowId: string
  columnId: string
}

export type ChoiceMatrixValue = MatrixSelection[]

export type AnswerValue =
  | ChoiceValue
  | FileUploadValue
  | AddressValue
  | FullNameValue
  | DateRangeValue
  | InputTableValue
  | ChoiceMatrixValue
  | ServerSidePaymentValue
  | ClientSidePaymentValue
  | any

export interface StringVariable {
  id: string
  name: string
  kind: 'string'
  value: string
  logics: LogicPayload[]
}

export interface NumberVariable extends Omit<StringVariable, 'kind' | 'value'> {
  kind: 'number'
  value: number
}

export type Variable = StringVariable | NumberVariable

export interface TextCondition {
  comparison:
    | ComparisonEnum.IS
    | ComparisonEnum.IS_NOT
    | ComparisonEnum.CONTAINS
    | ComparisonEnum.DOES_NOT_CONTAIN
    | ComparisonEnum.STARTS_WITH
    | ComparisonEnum.ENDS_WITH
  expected?: string
}

export interface SingleChoiceCondition {
  comparison: ComparisonEnum.IS | ComparisonEnum.IS_NOT
  expected?: string
}

export interface MultipleChoiceCondition {
  comparison:
    | ComparisonEnum.IS
    | ComparisonEnum.IS_NOT
    | ComparisonEnum.CONTAINS
    | ComparisonEnum.DOES_NOT_CONTAIN
  // IS and IS_NOT should be used with array
  expected?: string | string[]
}

export interface DateCondition {
  comparison:
    | ComparisonEnum.IS
    | ComparisonEnum.IS_NOT
    | ComparisonEnum.IS_BEFORE
    | ComparisonEnum.IS_AFTER
  expected?: string
}

export interface NumberCondition {
  comparison:
    | ComparisonEnum.EQUAL
    | ComparisonEnum.NOT_EQUAL
    | ComparisonEnum.GREATER_THAN
    | ComparisonEnum.LESS_THAN
    | ComparisonEnum.GREATER_OR_EQUAL_THAN
    | ComparisonEnum.LESS_OR_EQUAL_THAN
  expected?: number
}

export interface OtherCondition {
  comparison: ComparisonEnum.IS_EMPTY | ComparisonEnum.IS_NOT_EMPTY
}

export interface StringVariableCondition extends TextCondition {
  ref?: string
}

export interface NumberVariableCondition extends NumberCondition {
  ref?: string
}

export type LogicCondition =
  | TextCondition
  | SingleChoiceCondition
  | MultipleChoiceCondition
  | DateCondition
  | NumberCondition
  | StringVariableCondition
  | NumberVariableCondition
  | OtherCondition

export interface NavigateAction {
  kind: ActionEnum.NAVIGATE
  fieldId: string
}

export interface NumberCalculateAction {
  kind: ActionEnum.CALCULATE
  variable: string
  operator:
    | CalculateEnum.ADDITION
    | CalculateEnum.SUBTRACTION
    | CalculateEnum.MULTIPLICATION
    | CalculateEnum.DIVISION
    | CalculateEnum.ASSIGNMENT
  value?: number | string
  ref?: string
}

export interface StringCalculateAction extends Omit<NumberCalculateAction, 'operator'> {
  operator: CalculateEnum.ADDITION | CalculateEnum.ASSIGNMENT
}

export type LogicAction = NavigateAction | NumberCalculateAction | StringCalculateAction

export interface LogicPayload {
  id: string
  condition: LogicCondition
  action: LogicAction
}

export interface Logic {
  fieldId: string
  payloads: LogicPayload[]
  // Choice questions only: send every answer to its own question via one "is" jump each.
  branchByAnswer?: boolean
}
