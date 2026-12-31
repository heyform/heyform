import {
  ActionEnum,
  AgentBuilderTools,
  AgentPlace,
  AgentQuestionImage,
  AgentQuestionInput,
  CalculateEnum,
  ComparisonEnum,
  FORM_FIELD_KINDS,
  FieldKindEnum,
  FieldLayoutAlignEnum
} from '@heyform-inc/shared-types-enums'
import { type ToolSet, tool } from 'ai'
import { z } from 'zod'

import { MAX_PLACEHOLDER_LENGTH } from '@heyform-inc/answer-utils'

import { ApiTool } from '../rest-api/tools'
import { AGENT_TOOLS } from './agent-tools'

// Keeps the schemas the same as the types the web app runs the tools with
type Shape<T> = { [K in keyof Required<T>]: z.ZodType<T[K]> }

const text = z
  .string()
  .describe(
    'Text, with <b>, <i>, <u>, <s>, <br> and <a href="https://…"> where it helps. {{question:ID}} shows the answer to an earlier question, {{variable:ID}} a variable and {{hidden:NAME}} a hidden field.'
  )
const questionId = z.string().describe('Question ID from read_form')

const item = z.object({
  id: z.string().optional().describe('Keep the ID of one that exists. Leave it out for a new one.'),
  label: z.string()
})

const brightness = z.number().int().min(-100).max(100)
const imageId = z.string().describe('Image ID from search_photos or generate_images')

const image: Shape<AgentQuestionImage> = {
  id: imageId
    .optional()
    .describe('Image ID from search_photos or generate_images. Left out: keeps the image.'),
  layout: z
    .enum(FieldLayoutAlignEnum)
    .optional()
    .describe(
      'inline (default): with the text. float_left, float_right: next to it. split_left, split_right: fills half of the page. cover: fills the page, behind the text.'
    ),
  brightness: brightness
    .optional()
    .describe('Not for inline. Below 0 is darker, so light text on a cover stays easy to read.')
}

const questionShape: Shape<AgentQuestionInput> = {
  title: text.optional(),
  description: text.optional(),
  required: z.boolean().optional().describe('Not for welcome, statement, group or thank_you'),
  placeholder: z
    .string()
    .max(MAX_PLACEHOLDER_LENGTH)
    .optional()
    .describe(
      'short_text, long_text, number, email, url: an example answer shown in the empty input. An empty one brings back the default.'
    ),
  image: z
    .object(image)
    .nullable()
    .optional()
    .describe('An image with the question. null removes it.'),
  choices: z
    .array(
      item.extend({
        image: imageId
          .nullable()
          .optional()
          .describe(
            'picture_choice: image ID from search_photos or generate_images. null removes the image. Left out: unchanged.'
          ),
        limit: z
          .number()
          .int()
          .min(1)
          .nullable()
          .optional()
          .describe('How many people can pick it. null removes the limit.')
      })
    )
    .optional()
    .describe('multiple_choice, picture_choice: all options in order. Ones left out are removed.'),
  allowMultiple: z.boolean().optional().describe('multiple_choice, picture_choice'),
  minChoices: z.number().int().min(0).nullable().optional().describe('With allowMultiple'),
  maxChoices: z.number().int().min(1).nullable().optional().describe('With allowMultiple'),
  allowOther: z.boolean().optional().describe('multiple_choice, picture_choice: add "Other"'),
  randomize: z.boolean().optional().describe('multiple_choice, picture_choice: shuffle options'),
  verticalAlignment: z.boolean().optional().describe('multiple_choice: options below each other'),
  total: z.number().int().min(5).max(10).optional().describe('rating, opinion_scale: 5-10'),
  shape: z.enum(['star', 'heart', 'thumb_up', 'happy', 'crown']).optional().describe('rating'),
  leftLabel: z.string().max(24).optional().describe('opinion_scale'),
  centerLabel: z.string().max(24).optional().describe('opinion_scale'),
  rightLabel: z.string().max(24).optional().describe('opinion_scale'),
  dateFormat: z.string().optional().describe('date, date_range: such as DD/MM/YYYY or YYYY-MM-DD'),
  allowTime: z.boolean().optional().describe('date, date_range: also ask for a time'),
  defaultCountryCode: z
    .string()
    .optional()
    .describe('phone_number: two-letter country code, such as US'),
  buttonText: z.string().max(24).optional().describe('welcome, statement, group'),
  rows: z.array(item).optional().describe('choice_matrix: all rows, at least 1'),
  columns: z
    .array(item)
    .optional()
    .describe('choice_matrix: all columns, at least 2. input_table: all columns, at least 1.'),
  currency: z.string().optional().describe('payment: such as USD or EUR'),
  price: z
    .number()
    .min(0)
    .optional()
    .describe(
      'payment: amount in the currency, such as 9.99. The user has to connect Stripe in the question themselves.'
    ),
  redirectUrl: z
    .string()
    .nullable()
    .optional()
    .describe('thank_you: web page people are sent to from here. null turns it off.'),
  redirectDelay: z
    .number()
    .int()
    .min(0)
    .optional()
    .describe('thank_you: seconds before the redirect')
}

const kind = z.enum(FORM_FIELD_KINDS as [FieldKindEnum, ...FieldKindEnum[]])
const newQuestion = z.object({
  kind: kind.describe('welcome is the first page, thank_you is an ending'),
  ...questionShape
})

const place: Shape<AgentPlace> = {
  after: z.string().optional().describe('ID of the question to put them after'),
  before: z.string().optional().describe('ID of the question to put them before'),
  groupId: z.string().optional().describe('ID of the group to put them in, at its end')
}

const hex = z.string().describe('Hex color, such as #1d4ed8')

// Without strict types, zod takes a union for optional
const startValue: z.ZodType<number | string> = z
  .union([z.number(), z.string()])
  .describe('Value at the start')

interface BuilderTool<T> {
  description: string
  input: Shape<T>
  readOnly?: boolean
}

// These run in the browser, on the form that is open in the builder. The person sees each edit
// at once, can undo it, and the builder saves it as if they had made it themselves. The builder
// checks what the model sends against the form: see Builder/Agent in the web app.
const BUILDER_TOOLS: { [K in keyof AgentBuilderTools]: BuilderTool<AgentBuilderTools[K]> } = {
  read_form: {
    description:
      'Read the form as it is in the builder now: questions in order, logic, variables, hidden fields, theme, display settings and the question the user has selected. A long form comes without its details: ask for the questions you need by ID.',
    input: {
      questionIds: z.array(z.string()).optional().describe('Only these questions, in full')
    },
    readOnly: true
  },
  add_questions: {
    description:
      'Add questions, in the given order. Without a place they go at the end, before the endings. A welcome page always goes first and endings always go last. Returns the new IDs.',
    input: {
      questions: z
        .array(
          newQuestion.extend({
            questions: z.array(newQuestion).optional().describe('group: the questions in it')
          })
        )
        .min(1)
        .max(50),
      ...place
    }
  },
  update_questions: {
    description:
      'Change questions. Send only what changes. Changing the kind keeps the title and what the new kind also has.',
    input: {
      questions: z
        .array(z.object({ id: questionId, kind: kind.optional(), ...questionShape }))
        .min(1)
        .max(100)
    }
  },
  move_questions: {
    description: 'Move questions, in the given order, to one place. Give one of the three places.',
    input: { ids: z.array(z.string()).min(1), ...place }
  },
  delete_questions: {
    description:
      'Delete questions, with the logic that starts from them. Rules that lead to them are removed too.',
    input: { ids: z.array(z.string()).min(1) }
  },
  set_logic: {
    description:
      'Replace all logic of one question. Rules are checked from top to bottom when it has been answered. People can only be sent to a question or ending that comes later.',
    input: {
      questionId,
      next: z
        .string()
        .nullable()
        .optional()
        .describe(
          'ID of where people go when no rule matches. null means the question after this one. Left out: unchanged.'
        ),
      rules: z
        .array(
          z.object({
            comparison: z
              .enum(ComparisonEnum)
              .describe(
                'Text, email, url, phone_number: is, is_not, contains, does_not_contain, starts_with, ends_with. Choices: is, is_not, contains, does_not_contain. yes_no, legal_terms: is, is_not. number, rating, opinion_scale: equal, not_equal, greater_than, less_than, greater_or_equal_than, less_or_equal_than. date: is, is_not, is_before, is_after. All other kinds: is_empty, is_not_empty.'
              ),
            value: z
              .union([z.string(), z.number(), z.boolean(), z.array(z.string())])
              .optional()
              .describe(
                'What to compare with. Choices and yes_no: a choice ID, or a list of them for is and is_not with allowMultiple. "Other" has the ID "__other__". legal_terms: true or false. date: YYYY-MM-DD. Not for is_empty and is_not_empty.'
              ),
            action: z.enum(ActionEnum),
            goTo: z.string().optional().describe('navigate: ID of a later question or ending'),
            variableId: z.string().optional().describe('calculate: variable ID'),
            operator: z
              .enum(CalculateEnum)
              .optional()
              .describe('calculate. A string variable only has addition and assignment.'),
            amount: z
              .union([z.number(), z.string()])
              .optional()
              .describe('calculate: what to add, subtract, multiply or divide by, or set')
          })
        )
        .describe('An empty list removes all rules')
    }
  },
  update_variables: {
    description:
      'Add, change or delete variables, such as a score. Rules change their value while someone fills in the form. Returns all variables with their IDs.',
    input: {
      set: z
        .array(
          z.object({
            id: z.string().optional().describe('Leave out for a new variable'),
            name: z.string(),
            kind: z.enum(['number', 'string']).describe('Fixed once it exists'),
            value: startValue
          })
        )
        .optional(),
      delete: z.array(z.string()).optional().describe('Variable IDs')
    }
  },
  update_hidden_fields: {
    description:
      'Add, rename or delete hidden fields, which are filled in from the form’s link. Returns all hidden fields with their IDs.',
    input: {
      set: z
        .array(
          z.object({
            id: z.string().optional().describe('Leave out for a new hidden field'),
            name: z.string()
          })
        )
        .optional(),
      delete: z.array(z.string()).optional().describe('Hidden field IDs')
    }
  },
  update_theme: {
    description:
      'Change how the form looks. Send only what changes. Keep text easy to read on its background. People who open the published form see it straight away.',
    input: {
      fontFamily: z.string().optional().describe('One of the fonts that read_form lists'),
      questionTextColor: hex.optional(),
      answerTextColor: hex.optional(),
      buttonBackground: hex.optional(),
      buttonTextColor: hex.optional(),
      backgroundColor: hex.optional(),
      backgroundGradient: z
        .object({ angle: z.number().min(0).max(360), colors: z.array(hex).min(2).max(5) })
        .nullable()
        .optional()
        .describe('Shown over the background color, in place of an image. null removes either.'),
      backgroundImage: imageId
        .optional()
        .describe('Image ID from search_photos or generate_images. Shown in place of a gradient.'),
      backgroundBrightness: brightness.optional()
    }
  },
  update_display_settings: {
    description:
      'Change how people move through the form, and the image in its link preview. Send only what changes. People who open the published form see it straight away. Use update_form_settings for all other settings.',
    input: {
      enableProgress: z.boolean().optional().describe('Progress bar'),
      enableQuestionList: z.boolean().optional().describe('List of all questions'),
      enableNavigationArrows: z.boolean().optional().describe('Previous and next arrows'),
      enableAutoAdvance: z.boolean().optional().describe('Move on after a single choice'),
      enableLanguageSwitcher: z.boolean().optional().describe('Let people pick a language'),
      enableSubmitButtonText: z.boolean().optional().describe('Use the custom submit button text'),
      submitButtonText: z.string().max(40).optional(),
      linkPreviewImage: imageId
        .nullable()
        .optional()
        .describe(
          'Image ID from search_photos or generate_images, for the preview that apps show with a link to the form. null removes the image.'
        )
    }
  }
}

export const BROWSER_TOOLS = new Set(Object.keys(BUILDER_TOOLS))

export const builderTools: ToolSet = Object.fromEntries(
  Object.entries(BUILDER_TOOLS).map(([name, { description, input }]) => [
    name,
    tool({ description, inputSchema: z.object(input) })
  ])
)

// What else the agent can do in the builder. Submissions stay out: edits run without asking, so
// what strangers wrote in them can't be allowed to reach the model here.
const FORM_TOOLS = [
  'get_form_analytics',
  'get_form_report',
  'update_form_settings',
  'rename_form',
  'publish_form'
]

// The builder has saved the draft by the time a person approves this, so the model doesn't have to
// repeat it.
const publishSaved = (formId: string): Pick<ApiTool, 'description' | 'input' | 'run'> => ({
  description: 'Publish the form as it is in the builder now, so people get these questions.',
  input: {},
  run: async (api, principal) => {
    const { version, drafts, draftLogics: logics } = await api.getForm(principal, formId)
    return api.publishForm(principal, formId, { version, drafts, logics })
  }
})

// The server fills in the form, so a chat can't reach another one.
export function formTools(formId: string) {
  return AGENT_TOOLS.filter(({ name }) => FORM_TOOLS.includes(name)).map(({ run, ...rest }) => {
    if (rest.name === 'publish_form') return { ...rest, ...publishSaved(formId) }
    const { formId: _, ...input } = rest.input
    return {
      ...rest,
      input,
      run: (api, principal, args) => run(api, principal, { ...args, formId })
    } as (typeof AGENT_TOOLS)[number]
  })
}

export const READ_ONLY_TOOLS = new Set([
  'search_photos',
  ...AGENT_TOOLS.filter(tool => tool.readOnly).map(tool => tool.name),
  ...Object.entries(BUILDER_TOOLS)
    .filter(([, tool]) => tool.readOnly)
    .map(([name]) => name)
])
