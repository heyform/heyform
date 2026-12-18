import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import ts from 'typescript'

import { documentId, report } from './helpers/graphql-report'
import {
  GraphQLSchema,
  IntrospectionQuery,
  buildClientSchema,
  getIntrospectionQuery,
  parse,
  validate
} from 'graphql'

import { E2EClient } from './helpers/client'
import { signUpUser } from './helpers/fixtures'
import { defineSuite } from './helpers/runner'

function webDocuments(path: string) {
  const file = resolve(__dirname, '../../../webapp/src', path)
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
  const documents: Record<string, string> = {}
  for (const statement of source.statements) {
    if (!ts.isVariableStatement(statement)) continue
    for (const declaration of statement.declarationList.declarations) {
      const name = declaration.name.getText(source)
      const init = declaration.initializer
      if (!init) continue
      const tagged = ts.isTaggedTemplateExpression(init) && init.tag.getText(source) === 'gql'
      if (!tagged && !name.endsWith('_GQL')) continue
      const text = tagged ? init.template : init
      assert.ok(
        ts.isNoSubstitutionTemplateLiteral(text),
        'Expected a literal GraphQL document for ' + name
      )
      documents[name] = text.text
    }
  }
  assert.ok(Object.keys(documents).length, 'No GraphQL documents in ' + path)
  return documents
}

export function checkDocuments(
  schema: GraphQLSchema,
  documents: Record<string, string>[],
  knownMissing: string[]
) {
  const supported: Record<string, string> = {}
  const missing = new Set<string>()
  const failures: string[] = []
  for (const source of documents) {
    for (const [name, query] of Object.entries(source)) {
      const doc = parse(query)
      const definition = doc.definitions[0]
      assert.ok(doc.definitions.length === 1 && definition.kind === 'OperationDefinition', name)
      const field = definition.selectionSet.selections[0]
      assert.ok(definition.selectionSet.selections.length === 1 && field.kind === 'Field', name)
      const root = schema.getRootType(definition.operation)
      assert.ok(root, name)
      const key = root.name + '.' + field.name.value
      // Only a missing root is grandfathered. Once implemented it must validate in full.
      if (!root.getFields()[field.name.value] && knownMissing.includes(key)) {
        missing.add(key)
        continue
      }
      for (const error of validate(schema, doc)) failures.push(name + ' — ' + error.message)
      supported[documentId(query)] = name
    }
  }
  for (const key of knownMissing)
    if (!missing.has(key)) failures.push('Remove stale unsupported root ' + key)
  assert.deepEqual(failures, [])
  return { supported, unsupported: [...missing].sort() }
}

export function build(baseUrl: string) {
  const { suite, test } = defineSuite('GraphQL contract')
  const web = webDocuments('consts/gql.ts')
  const endpoint = webDocuments('pages/form/Render/service/endpoint.ts')
  test('validates webapp documents against the running server schema', async () => {
    const client = new E2EClient({ baseUrl })
    const schema = await client.gqlOk<IntrospectionQuery>(
      'IntrospectionQuery',
      getIntrospectionQuery()
    )
    const result = checkDocuments(
      buildClientSchema(schema),
      [web, endpoint],
      JSON.parse(readFileSync(resolve(__dirname, 'unsupported-roots.json'), 'utf8'))
    )
    if (report) Object.assign(report, result)
    process.stdout.write(
      'GraphQL documents validated ' +
        Object.keys(result.supported).length +
        ', known unsupported roots ' +
        result.unsupported.length +
        '\n'
    )
  })
  test('publishes, submits and reads back with the webapp documents', async () => {
    const { client } = await signUpUser(baseUrl)
    const teamId = await client.gqlOk('createTeam', web.CREATE_WORKSPACE_GQL, {
      input: { name: 'Contracts', projectName: 'Project' }
    })
    const teams = await client.gqlOk<{ id: string; projects: { id: string }[] }[]>(
      'teams',
      web.WORKSPACES_GQL
    )
    const projectId = teams.find(t => t.id === teamId)!.projects[0].id
    const name = 'Contract form'
    const formId = await client.gqlOk('createForm', web.CREATE_FORM_GQL, {
      input: { projectId, name, kind: 1, interactiveMode: 1 }
    })
    const variables = { input: { formId } }
    const summary = await client.gqlOk('formDetail', web.FORM_SUMMARY_GQL, variables)
    assert.equal(summary.teamId, teamId)
    assert.equal(summary.name, name)
    const editor = await client.gqlOk('formDetail', web.FORM_DETAIL_GQL, variables)
    assert.equal(editor.id, formId)
    assert.equal(editor.isDraft, true)
    const drafts = [
      { id: 'question', kind: 'short_text', title: ['Question'] },
      { id: 'end', kind: 'thank_you', title: ['Thanks'] }
    ]
    await client.gqlOk('publishForm', web.PUBLISH_FORM_SQL, {
      input: { formId, version: editor.version, drafts }
    })
    const guest = new E2EClient({ baseUrl })
    const form = await guest.gqlOk('publicForm', web.PUBLIC_FORM_GQL, variables)
    assert.equal(form.id, formId)
    assert.equal(form.settings.active, true)
    assert.deepEqual(
      form.fields.map(({ id, kind }) => ({ id, kind })),
      drafts.map(({ id, kind }) => ({ id, kind }))
    )
    const denied = await guest.gql('formDetail', web.FORM_DETAIL_GQL, variables)
    assert.ok(denied.errors.length)
    assert.ok(!denied.raw.data?.formDetail)

    const openToken = await guest.gqlOk<string>('openForm', endpoint.OPEN_FORM_GQL, variables)
    await guest.gqlOk('completeSubmission', endpoint.COMPLETE_SUBMISSION_GQL, {
      input: { formId, openToken, hiddenFields: [], answers: { question: 'Contract answer' } }
    })
    const inbox = await client.gqlOk('submissions', web.SUBMISSIONS_GQL, {
      input: { formId, category: 'inbox', page: 1, limit: 10 }
    })
    assert.equal(inbox.total, 1)
    assert.equal(inbox.submissions.length, 1)
    const [answer] = inbox.submissions[0].answers
    assert.equal(answer.id, 'question')
    assert.equal(answer.value, 'Contract answer')
  })
  return suite
}
