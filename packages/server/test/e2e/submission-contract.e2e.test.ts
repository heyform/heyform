import assert from 'assert'

import { E2EClient } from './helpers/client'
import { signUpUser } from './helpers/fixtures'
import {
  COMPLETE_SUBMISSION_GQL,
  CREATE_FORM_GQL,
  CREATE_TEAM_GQL,
  FORM_DETAIL_GQL,
  OPEN_FORM_GQL,
  PUBLISH_FORM_GQL,
  TEAMS_GQL,
  UPDATE_FORM_SCHEMAS_GQL,
  UPDATE_SUBMISSION_ANSWER_GQL
} from './helpers/gql'
import { uniqueName } from './helpers/random'
import { defineSuite } from './helpers/runner'

const SUBMISSION_CONTENT_GQL = /* GraphQL */ `
  query submissions($input: SubmissionsInput!) {
    submissions(input: $input) {
      total
      submissions {
        id
        answers
        edits {
          from
          to
          editorName
          editedAt
          source
        }
      }
    }
  }
`

interface Submission {
  id: string
  answers: Array<{ id: string; kind: string; value: unknown }>
  edits: Array<{
    from: { value: unknown } | null
    to: { id: string; value: unknown }
    editorName?: string
    editedAt: number
    source: string
  }>
}

export function build(baseUrl: string) {
  const { suite, test } = defineSuite('submission contract')

  test('updates and appends answers as the owner and rejects unauthorized edits', async () => {
    const { client: owner } = await signUpUser(baseUrl)
    const teamId = await owner.gqlOk<string>('createTeam', CREATE_TEAM_GQL, {
      input: { name: uniqueName('Submission edits'), projectName: 'Survey' }
    })
    const teams = await owner.gqlOk<Array<{ id: string; projects: Array<{ id: string }> }>>(
      'teams',
      TEAMS_GQL
    )
    const projectId = teams.find(team => team.id === teamId)?.projects[0]?.id
    assert.ok(projectId, 'the new team has a project')
    const formId = await owner.gqlOk<string>('createForm', CREATE_FORM_GQL, {
      input: { projectId, name: 'Submission edits', kind: 1, interactiveMode: 1 }
    })
    const question = {
      id: 'response',
      kind: 'short_text',
      title: ['Response'],
      validations: { required: true }
    }
    const note = { id: 'note', kind: 'short_text', title: ['Note'] }
    const ending = { id: 'end', kind: 'thank_you', title: ['Thanks!'] }

    async function publish(drafts: Array<Omit<typeof question, 'validations'>>) {
      const { version } = await owner.gqlOk<{ version: number }>('formDetail', FORM_DETAIL_GQL, {
        input: { formId }
      })
      const saved = await owner.gqlOk<{ version: number }>(
        'updateFormSchemas',
        UPDATE_FORM_SCHEMAS_GQL,
        { input: { formId, version, drafts } }
      )
      assert.strictEqual(
        await owner.gqlOk('publishForm', PUBLISH_FORM_GQL, {
          input: { formId, version: saved.version, drafts }
        }),
        true
      )
    }

    async function readSubmission() {
      const inbox = await owner.gqlOk<{ total: number; submissions: Submission[] }>(
        'submissions',
        SUBMISSION_CONTENT_GQL,
        { input: { formId, category: 'inbox', page: 1, limit: 10 } }
      )
      assert.strictEqual(inbox.total, 1)
      assert.strictEqual(inbox.submissions.length, 1)
      return inbox.submissions[0]
    }

    await publish([question, ending])
    const respondent = new E2EClient({ baseUrl })
    const openToken = await respondent.gqlOk<string>('openForm', OPEN_FORM_GQL, {
      input: { formId }
    })
    await respondent.gqlOk('completeSubmission', COMPLETE_SUBMISSION_GQL, {
      input: { formId, openToken, hiddenFields: [], answers: { [question.id]: 'Original' } }
    })

    const original = await readSubmission()
    assert.ok(original.id)
    assert.strictEqual(original.answers.length, 1)
    const [originalAnswer] = original.answers
    assert.strictEqual(originalAnswer.id, question.id)
    assert.strictEqual(originalAnswer.value, 'Original')

    assert.deepStrictEqual(original.edits, [])

    const editVariables = (id: string, value: string | null) => ({
      input: { formId, submissionId: original.id, answer: { id, value } }
    })

    assert.strictEqual(
      await owner.gqlOk(
        'updateSubmissionAnswer',
        UPDATE_SUBMISSION_ANSWER_GQL,
        editVariables(question.id, 'Corrected')
      ),
      true
    )
    const correctedAnswer = { ...originalAnswer, value: 'Corrected' }
    const { edits, ...corrected } = await readSubmission()
    assert.deepStrictEqual(corrected, { id: original.id, answers: [correctedAnswer] })
    assert.strictEqual(edits.length, 1)
    assert.deepStrictEqual(edits[0].from, originalAnswer)
    assert.strictEqual(edits[0].to.value, 'Corrected')
    assert.strictEqual(edits[0].source, 'dashboard')
    assert.ok(edits[0].editorName)
    assert.ok(Math.abs(edits[0].editedAt - Date.now() / 1000) < 60)

    // A field published after the submission has no stored answer to update.
    await publish([question, note, ending])
    assert.strictEqual(
      await owner.gqlOk(
        'updateSubmissionAnswer',
        UPDATE_SUBMISSION_ANSWER_GQL,
        editVariables(note.id, 'Added later')
      ),
      true
    )
    const appended = await readSubmission()
    assert.strictEqual(appended.id, original.id)
    assert.strictEqual(appended.answers.length, 2)
    assert.deepStrictEqual(
      appended.answers.find(answer => answer.id === question.id),
      correctedAnswer
    )
    const addedAnswer = appended.answers.find(answer => answer.id === note.id)
    assert.strictEqual(addedAnswer?.kind, note.kind)
    assert.strictEqual(addedAnswer?.value, 'Added later')
    assert.strictEqual(appended.edits.length, 2)
    assert.strictEqual(appended.edits[1].from, null)

    // Saving the same answer again changes nothing.
    await owner.gqlOk(
      'updateSubmissionAnswer',
      UPDATE_SUBMISSION_ANSWER_GQL,
      editVariables(note.id, 'Added later')
    )
    assert.deepStrictEqual(await readSubmission(), appended)
    const report = await owner.gqlOk<any>(
      'formReport',
      `query formReport($input: FormDetailInput!) { formReport(input: $input) { total edited } }`,
      { input: { formId } }
    )
    assert.deepStrictEqual(report, { total: 1, edited: 1 })

    const { client: outsider } = await signUpUser(baseUrl)
    for (const [client, message] of [
      [respondent, /Unauthorized/i],
      [outsider, /permission to access the workspace/i]
    ] as const) {
      const denied = await client.gql(
        'updateSubmissionAnswer',
        UPDATE_SUBMISSION_ANSWER_GQL,
        editVariables(question.id, 'Unauthorized edit')
      )
      assert.match(denied.errors[0]?.message ?? '', message)
      assert.deepStrictEqual(await readSubmission(), appended)
    }

    // The dashboard shows why an answer was refused.
    const refused = await owner.gql(
      'updateSubmissionAnswer',
      UPDATE_SUBMISSION_ANSWER_GQL,
      editVariables(question.id, null)
    )
    assert.strictEqual(refused.errors[0]?.message, 'This field is required')
    assert.deepStrictEqual(await readSubmission(), appended)

    // An optional answer can be cleared.
    await owner.gqlOk(
      'updateSubmissionAnswer',
      UPDATE_SUBMISSION_ANSWER_GQL,
      editVariables(note.id, null)
    )
    const cleared = await readSubmission()
    assert.strictEqual(cleared.answers.find(answer => answer.id === note.id)?.value, null)
    assert.strictEqual(cleared.edits[2].from?.value, 'Added later')
  })

  return suite
}
