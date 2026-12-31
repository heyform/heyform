import { FieldKindEnum, FormField } from '@heyform-inc/shared-types-enums'
import assert from 'assert'

import { ExportFileService, answerToText } from '../src/service/export-file.service'

function parseCsvRow(value: string): string[] {
  const cells: string[] = []
  let cell = ''
  let quoted = false

  for (let index = 0; index < value.length; index += 1) {
    const character = value[index]

    if (character === '"') {
      if (quoted && value[index + 1] === '"') {
        cell += '"'
        index += 1
      } else {
        quoted = !quoted
      }
    } else if (character === ',' && !quoted) {
      cells.push(cell)
      cell = ''
    } else {
      cell += character
    }
  }

  cells.push(cell)
  return cells
}

async function testExportsRepeatedQuestionTitlesByFieldId() {
  const formFields: FormField[] = Array.from({ length: 9 }, (_, index) => [
    {
      id: `appeal-${index + 1}`,
      kind: FieldKindEnum.OPINION_SCALE,
      title: 'Appeal'
    },
    {
      id: `likelihood-${index + 1}`,
      kind: FieldKindEnum.OPINION_SCALE,
      title: 'Likelihood'
    }
  ]).flat()

  const expectedAnswers = formFields.map((field, index) => `${index + 1}`)
  const csv = await new ExportFileService().csv(
    formFields,
    [],
    [
      {
        id: 'submission-1',
        pseudonymId: '7KQ2-9MX4',
        answers: formFields.map((field, index) => ({
          id: field.id,
          kind: field.kind,
          title: field.title,
          value: expectedAnswers[index]
        })),
        hiddenFields: []
      } as any
    ]
  )

  const [header, row] = csv.split(/\r?\n/)

  assert.deepStrictEqual(parseCsvRow(header), [
    '#',
    'Pseudonym ID',
    ...formFields.map(field => field.title),
    'Start Date (UTC)',
    'Submit Date (UTC)'
  ])
  assert.deepStrictEqual(parseCsvRow(row), [
    'submission-1',
    '7KQ2-9MX4',
    ...expectedAnswers,
    '',
    ''
  ])
}

async function testExportsMultipleChoiceOtherText() {
  const formField: FormField = {
    id: 'favorite-colors',
    kind: FieldKindEnum.MULTIPLE_CHOICE,
    title: 'Favorite colors',
    properties: {
      allowMultiple: true,
      allowOther: true,
      choices: [
        { id: 'red', label: 'Red' },
        { id: 'blue', label: 'Blue' }
      ]
    }
  }
  const csv = await new ExportFileService().csv(
    [formField],
    [],
    [
      {
        id: 'submission-1',
        answers: [
          {
            id: formField.id,
            kind: formField.kind,
            title: formField.title,
            properties: formField.properties,
            value: {
              value: ['red'],
              other: 'Chartreuse'
            }
          }
        ],
        hiddenFields: []
      } as any
    ]
  )

  const [, row] = csv.split(/\r?\n/)
  assert.deepStrictEqual(parseCsvRow(row), ['submission-1', 'Red, Chartreuse', '', ''])
}

async function testExportsBlankOtherAsOther() {
  const formField: FormField = {
    id: 'favorite-colors',
    kind: FieldKindEnum.MULTIPLE_CHOICE,
    title: 'Favorite colors',
    properties: {
      allowMultiple: true,
      allowOther: true,
      allowBlankOther: true,
      choices: [
        { id: 'red', label: 'Red' },
        { id: 'blue', label: 'Blue' }
      ]
    }
  }
  const csv = await new ExportFileService().csv(
    [formField],
    [],
    [
      {
        id: 'submission-1',
        answers: [
          {
            id: formField.id,
            kind: formField.kind,
            title: formField.title,
            properties: formField.properties,
            value: { value: ['red'], other: '' }
          }
        ],
        hiddenFields: []
      } as any
    ]
  )

  const [, row] = csv.split(/\r?\n/)
  assert.deepStrictEqual(parseCsvRow(row), ['submission-1', 'Red, Other', '', ''])
}

async function testExportsLegacyFileUploadUrls() {
  const csv = await new ExportFileService().csv(
    [
      {
        id: 'attachment',
        kind: FieldKindEnum.FILE_UPLOAD,
        title: 'Attachment'
      }
    ],
    [],
    [
      {
        id: 'submission-1',
        answers: [
          {
            id: 'attachment',
            kind: FieldKindEnum.FILE_UPLOAD,
            title: 'Attachment',
            value: {
              filename: 'report.pdf',
              cdnUrlPrefix: 'https://cdn.example.com/uploads/',
              cdnKey: '/file-id'
            }
          }
        ],
        hiddenFields: []
      } as any
    ]
  )

  const [, row] = csv.split(/\r?\n/)

  assert.deepStrictEqual(parseCsvRow(row), [
    'submission-1',
    'https://cdn.example.com/uploads/file-id',
    '',
    ''
  ])
}

async function testKeepsNegativeNumbers() {
  const cells: [FieldKindEnum, unknown, string][] = [
    [FieldKindEnum.NUMBER, -5, '-5'],
    [FieldKindEnum.NUMBER, -0.75, '-0.75'],
    [FieldKindEnum.SHORT_TEXT, '-12.5', '-12.5'],
    [FieldKindEnum.SHORT_TEXT, '-1+1', `'-1+1`],
    [FieldKindEnum.SHORT_TEXT, '-5\n=1+1', `'-5\n=1+1`],
    [FieldKindEnum.PHONE_NUMBER, '+14155550100', `'+14155550100`]
  ]

  for (const [kind, value, expected] of cells) {
    const csv = await new ExportFileService().csv(
      [{ id: 'answer', kind, title: 'Answer' }],
      [{ id: 'hidden', name: 'Hidden' }],
      [
        {
          id: 'submission-1',
          answers: [{ id: 'answer', kind, title: 'Answer', value }],
          hiddenFields: [{ id: 'hidden', name: 'Hidden', value: String(value) }]
        } as any
      ]
    )
    const row = csv.slice(csv.indexOf('\n') + 1)

    assert.deepStrictEqual(parseCsvRow(row), ['submission-1', expected, expected, '', ''])
  }
}

async function testNamesTheEditedQuestions() {
  const fields: any[] = ['name', 'email'].map(id => ({
    id,
    kind: FieldKindEnum.SHORT_TEXT,
    title: id.toUpperCase()
  }))
  const edits = ['email', 'removed', 'email'].map(id => ({ to: { id, title: `=${id}` } }))
  const row = (id: string, edits: any[]): any => ({ id, answers: [], hiddenFields: [], edits })
  const exportRows = async (...rows: any[]) =>
    (await new ExportFileService().csv(fields, [], rows)).split('\n').map(parseCsvRow)

  assert.ok(!(await exportRows(row('s1', [])))[0].includes('Edited Answers'))
  const [header, untouched, edited] = await exportRows(row('s1', []), row('s2', edits))
  assert.strictEqual(header.at(-1), 'Edited Answers')
  assert.strictEqual(untouched.at(-1), '')
  assert.strictEqual(edited.at(-1), 'EMAIL; =removed')
}

async function testNeutralizesSpreadsheetFormulas() {
  const csv = await new ExportFileService().csv(
    [
      {
        id: 'formula-answer',
        kind: FieldKindEnum.SHORT_TEXT,
        title: '=1+1'
      },
      {
        id: 'whitespace-formula-answer',
        kind: FieldKindEnum.SHORT_TEXT,
        title: 'Safe title'
      },
      {
        id: 'control-formula-answer',
        kind: FieldKindEnum.SHORT_TEXT,
        title: 'Control-prefix formula'
      }
    ],
    [
      {
        id: 'formula-hidden',
        name: '  @SUM(A1)'
      }
    ],
    [
      {
        id: 'submission-1',
        answers: [
          {
            id: 'formula-answer',
            kind: FieldKindEnum.SHORT_TEXT,
            title: 'Formula answer',
            value: '=WEBSERVICE("https://attacker.test")'
          },
          {
            id: 'whitespace-formula-answer',
            kind: FieldKindEnum.SHORT_TEXT,
            title: 'Whitespace formula answer',
            value: '  -1+1'
          },
          {
            id: 'control-formula-answer',
            kind: FieldKindEnum.SHORT_TEXT,
            title: 'Control formula answer',
            value: '\u0000\u0007=1+1'
          }
        ],
        hiddenFields: [
          {
            id: 'formula-hidden',
            name: 'Formula hidden',
            value: "+cmd|' /C calc'!A0"
          }
        ]
      } as any
    ]
  )

  const [header, row] = csv.split(/\r?\n/)

  assert.deepStrictEqual(parseCsvRow(header), [
    '#',
    `'=1+1`,
    'Safe title',
    'Control-prefix formula',
    `'  @SUM(A1)`,
    'Start Date (UTC)',
    'Submit Date (UTC)'
  ])
  assert.deepStrictEqual(parseCsvRow(row), [
    'submission-1',
    `'=WEBSERVICE("https://attacker.test")`,
    `'  -1+1`,
    `'\u0000\u0007=1+1`,
    `'+cmd|' /C calc'!A0`,
    '',
    ''
  ])
}

async function testMalformedLegacyInputTableDoesNotBreakExport() {
  const csv = await new ExportFileService().csv(
    [
      {
        id: 'table',
        kind: FieldKindEnum.INPUT_TABLE,
        title: 'Table',
        properties: { tableColumns: [{ id: 'column_1', label: 'Column' }] }
      }
    ],
    [],
    [
      {
        id: 'submission-1',
        answers: [
          {
            id: 'table',
            kind: FieldKindEnum.INPUT_TABLE,
            title: 'Table',
            properties: { tableColumns: [{ id: 'column_1', label: 'Column' }] },
            value: 'malformed historical value'
          }
        ],
        hiddenFields: []
      } as any
    ]
  )

  const [, row] = csv.split(/\r?\n/)
  assert.deepStrictEqual(parseCsvRow(row), ['submission-1', '', '', ''])
}

function testScaleAnswersBecomeText() {
  for (const kind of [FieldKindEnum.OPINION_SCALE, FieldKindEnum.RATING]) {
    assert.strictEqual(answerToText({ id: 'score', kind, title: 'Score', value: 7 } as any), '7')
    assert.strictEqual(answerToText({ id: 'score', kind, title: 'Score', value: 0 } as any), '0')
  }
}

async function run() {
  testScaleAnswersBecomeText()
  await testExportsRepeatedQuestionTitlesByFieldId()
  await testExportsMultipleChoiceOtherText()
  await testExportsBlankOtherAsOther()
  await testExportsLegacyFileUploadUrls()
  await testNeutralizesSpreadsheetFormulas()
  await testNamesTheEditedQuestions()
  await testKeepsNegativeNumbers()
  await testMalformedLegacyInputTableDoesNotBreakExport()
}

if (require.main === module) {
  run().catch(error => {
    // eslint-disable-next-line no-console
    console.error(error)
    process.exitCode = 1
  })
}
