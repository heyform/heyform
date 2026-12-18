import assert from 'assert'

import { E2EClient } from './helpers/client'
import { SignedUpUser, signUpUser } from './helpers/fixtures'
import {
  ADD_PROJECT_MEMBER_GQL,
  CREATE_FORM_GQL,
  CREATE_PROJECT_GQL,
  CREATE_TEAM_GQL,
  FORMS_GQL,
  LEAVE_PROJECT_GQL,
  MOVE_FORM_GQL,
  TEAMS_GQL
} from './helpers/gql'
import { uniqueName } from './helpers/random'
import { defineSuite } from './helpers/runner'

export function build(baseUrl: string) {
  const { suite, test } = defineSuite('project contract')
  const formName = uniqueName('Project form')
  let owner: E2EClient
  let collaborator: SignedUpUser
  let teamId: string
  let sourceId: string
  let targetId: string
  let formId: string

  async function workspace(client: E2EClient) {
    const teams = await client.gqlOk<
      { id: string; inviteCode: string; projects: { id: string }[] }[]
    >('teams', TEAMS_GQL)
    const team = teams.find(row => row.id === teamId)
    assert.ok(team, 'workspace remains visible')
    return team
  }

  async function collaboratorProjects() {
    const team = await workspace(collaborator.client)
    return team.projects.map(project => project.id).sort()
  }

  function moveForm() {
    return collaborator.client.gqlOk<boolean>('moveForm', MOVE_FORM_GQL, {
      input: { formId, targetProjectId: targetId }
    })
  }

  async function assertFormIn(projectId: string) {
    const form = { id: formId, name: formName, teamId, projectId, status: 1 }
    for (const id of [sourceId, targetId]) {
      const forms = await owner.gqlOk('forms', FORMS_GQL, { input: { projectId: id, status: 1 } })
      assert.deepStrictEqual(forms, id === projectId ? [form] : [])
    }
  }

  test('the invited collaborator starts with access only to the source project', async () => {
    owner = (await signUpUser(baseUrl)).client
    teamId = await owner.gqlOk<string>('createTeam', CREATE_TEAM_GQL, {
      input: { name: uniqueName('Projects'), projectName: 'Source' }
    })
    const team = await workspace(owner)
    sourceId = team.projects[0].id
    collaborator = await signUpUser(baseUrl, { teamId, inviteCode: team.inviteCode })
    targetId = await owner.gqlOk<string>('createProject', CREATE_PROJECT_GQL, {
      input: { teamId, name: 'Target' }
    })
    formId = await owner.gqlOk<string>('createForm', CREATE_FORM_GQL, {
      input: { projectId: sourceId, name: formName, kind: 1, interactiveMode: 1 }
    })
    assert.deepStrictEqual(await collaboratorProjects(), [sourceId])
    await assertFormIn(sourceId)
  })

  test('moveForm leaves the form in place without access to the target', async () => {
    assert.strictEqual(await moveForm(), false)
    await assertFormIn(sourceId)
  })

  test('addProjectMember lets the owner add a collaborator who cannot join directly', async () => {
    const vars = { input: { projectId: targetId, memberId: collaborator.id } }
    const denied = await collaborator.client.gql('addProjectMember', ADD_PROJECT_MEMBER_GQL, vars)
    assert.match(denied.errors[0]?.message, /permission to access/)
    assert.deepStrictEqual(await collaboratorProjects(), [sourceId])

    const added = await owner.gqlOk<boolean>('addProjectMember', ADD_PROJECT_MEMBER_GQL, vars)
    assert.strictEqual(added, true)
    assert.deepStrictEqual(await collaboratorProjects(), [sourceId, targetId].sort())
  })

  test('moveForm transfers the same form once both projects are accessible', async () => {
    assert.strictEqual(await moveForm(), true)
    await assertFormIn(targetId)
  })

  test('leaveProject rejects the owner and preserves access to the source', async () => {
    const vars = { input: { projectId: targetId } }
    const denied = await owner.gql('leaveProject', LEAVE_PROJECT_GQL, vars)
    assert.match(denied.errors[0]?.message, /workspace owner cannot leave/)
    await assertFormIn(targetId)

    const left = await collaborator.client.gqlOk<boolean>('leaveProject', LEAVE_PROJECT_GQL, vars)
    assert.strictEqual(left, true)
    assert.deepStrictEqual(await collaboratorProjects(), [sourceId])
    const forms = await collaborator.client.gql('forms', FORMS_GQL, {
      input: { projectId: targetId, status: 1 }
    })
    assert.match(forms.errors[0]?.message, /permission to access/)
    await assertFormIn(targetId)
  })

  return suite
}
