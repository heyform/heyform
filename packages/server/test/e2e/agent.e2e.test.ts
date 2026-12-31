import assert from 'assert'

import { E2EClient } from './helpers/client'
import { signUpUser } from './helpers/fixtures'
import {
  AGENT_CHATS_GQL,
  AGENT_CHAT_GQL,
  AGENT_MODELS_GQL,
  AGENT_MODEL_GQL,
  CREATE_AGENT_CHAT_GQL,
  CREATE_FORM_GQL,
  CREATE_PROJECT_GQL,
  CREATE_TEAM_GQL,
  DELETE_AGENT_CHAT_GQL,
  LEAVE_TEAM_GQL,
  REMOVE_TEAM_MEMBER_GQL,
  RENAME_AGENT_CHAT_GQL
} from './helpers/gql'
import { uniqueName } from './helpers/random'
import { defineSuite } from './helpers/runner'
import { seedTeamMember } from './helpers/seed'

const ROLE_ADMIN = 1
const ROLE_MEMBER = 3

export function build(baseUrl: string) {
  const { suite, test } = defineSuite('agent')
  let owner: E2EClient
  let admin: E2EClient
  let teamId: string
  let chatId: string

  const titles = async (client: E2EClient, formId?: string) => {
    const chats = await client.gqlOk<any[]>('agentChats', AGENT_CHATS_GQL, {
      input: { teamId, formId }
    })
    return chats.map(chat => chat.title)
  }

  test('saves, renames and lists a chat', async () => {
    owner = (await signUpUser(baseUrl)).client
    teamId = await owner.gqlOk<string>('createTeam', CREATE_TEAM_GQL, {
      input: { name: uniqueName('Agent'), projectName: 'Research' }
    })
    chatId = await owner.gqlOk<string>('createAgentChat', CREATE_AGENT_CHAT_GQL, {
      input: { teamId, title: `  Which forms\nare open? ${'x'.repeat(100)}` }
    })
    const [title] = await titles(owner)
    assert.ok(title.startsWith('Which forms are open? x') && title.endsWith('…'), title)
    assert.strictEqual([...title].length, 80)

    await owner.gqlOk('renameAgentChat', RENAME_AGENT_CHAT_GQL, {
      input: { teamId, chatId, title: 'Open forms' }
    })
    const chat = await owner.gqlOk<any>('agentChat', AGENT_CHAT_GQL, { input: { teamId, chatId } })
    assert.strictEqual(chat.title, 'Open forms')
    assert.deepStrictEqual(chat.messages, [])
  })

  test('keeps a chat private from the workspace admins', async () => {
    const user = await signUpUser(baseUrl)
    admin = user.client
    await seedTeamMember({ teamId, memberId: user.id, role: ROLE_ADMIN })

    assert.deepStrictEqual(await titles(admin), [])
    const read = await admin.gql('agentChat', AGENT_CHAT_GQL, { input: { teamId, chatId } })
    assert.strictEqual(read.errors[0]?.message, 'Chat not found')
    await admin.gql('renameAgentChat', RENAME_AGENT_CHAT_GQL, {
      input: { teamId, chatId, title: 'Mine now' }
    })
    await admin.gql('deleteAgentChat', DELETE_AGENT_CHAT_GQL, { input: { teamId, chatId } })
    assert.deepStrictEqual(await titles(owner), ['Open forms'])
  })

  test('keeps chats about a form with the form, for people who can open it', async () => {
    const projectId = await owner.gqlOk<string>('createProject', CREATE_PROJECT_GQL, {
      input: { teamId, name: 'Private', memberIds: [] }
    })
    const formId = await owner.gqlOk<string>('createForm', CREATE_FORM_GQL, {
      input: { projectId, name: 'Survey', interactiveMode: 1, kind: 1 }
    })
    await owner.gqlOk('createAgentChat', CREATE_AGENT_CHAT_GQL, {
      input: { teamId, title: 'Add a question', formId }
    })
    assert.deepStrictEqual(await titles(owner, formId), ['Add a question'])
    assert.deepStrictEqual(await titles(owner), ['Open forms'])

    const user = await signUpUser(baseUrl)
    await seedTeamMember({ teamId, memberId: user.id, role: ROLE_MEMBER })
    for (const id of [formId, 'missing']) {
      const input = { teamId, title: 'Mine', formId: id }
      const made = await user.client.gql('createAgentChat', CREATE_AGENT_CHAT_GQL, { input })
      assert.ok(made.errors.length)
      const listed = await user.client.gql('agentChats', AGENT_CHATS_GQL, {
        input: { teamId, formId: id }
      })
      assert.ok(listed.errors.length)
    }
  })

  test('keeps attached files for the owner of the chat', async () => {
    const path = `/api/workspaces/${teamId}/agent/chats/${chatId}/files`
    const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40, 1)])
    const logo = { filename: 'Logo é.png', contentType: 'image/png', data: png }
    const made = await owner.uploadFile(path, logo)
    assert.strictEqual(made.status, 200, made.text)
    const { url, ...file } = made.body
    assert.deepStrictEqual(file, {
      type: 'file',
      mediaType: 'image/png',
      filename: 'Logo é.png',
      providerMetadata: { heyform: { size: png.length } }
    })
    assert.ok(url.startsWith(`${path}/`))

    // As an <img> gets it, with cookies only
    const cookie = `${owner.jar.header()}; HEYFORM_DEVICE_ID=${owner.deviceId}`
    const shown = await fetch(baseUrl + url, { headers: { cookie } })
    assert.strictEqual(shown.status, 200)
    assert.strictEqual(shown.headers.get('content-type'), 'image/png')
    assert.match(shown.headers.get('cache-control')!, /private/)
    assert.match(shown.headers.get('content-security-policy')!, /sandbox/)
    assert.deepStrictEqual(Buffer.from(await shown.arrayBuffer()), png)

    // A page can't be passed off as something else, and is never opened on this address
    const page = await owner.uploadFile(path, {
      filename: 'page.txt',
      contentType: 'text/html',
      data: '<script>alert(1)</script>'
    })
    const text = await owner.restGet(page.body.url)
    assert.strictEqual(text.headers.get('content-type'), 'application/octet-stream')
    assert.match(text.headers.get('content-disposition')!, /^attachment/)
    for (const [filename, data] of [
      ['page.html', '<p>Hi</p>'],
      ['fake.png', '<p>Hi</p>']
    ]) {
      const refused = await owner.uploadFile(path, { filename, contentType: 'image/png', data })
      assert.strictEqual(refused.status, 400)
    }
    const large = await owner.uploadFile(path, {
      filename: 'large.txt',
      contentType: 'text/plain',
      data: Buffer.alloc(10 * 1024 * 1024 + 1, 97)
    })
    assert.strictEqual(large.status, 413)

    const { client: stranger } = await signUpUser(baseUrl)
    for (const client of [admin, stranger, new E2EClient({ baseUrl })]) {
      const read = await client.restGet(url)
      assert.ok([400, 401, 404].includes(read.status), String(read.status))
      const written = await client.uploadFile(path, logo)
      assert.ok([400, 401, 404].includes(written.status), String(written.status))
    }
    const id = url.split('/').pop()
    for (const folder of ['.private', '%2eprivate'])
      assert.notStrictEqual(
        (await owner.restGet(`/static/upload/${folder}/agent/${teamId}/${chatId}/${id}`)).status,
        200
      )
    const elsewhere = await fetch(baseUrl + path, {
      method: 'POST',
      headers: { cookie, origin: 'https://example.com' },
      body: new FormData()
    })
    assert.ok(elsewhere.status >= 400 && elsewhere.status < 500)
  })

  test('refuses people outside the workspace', async () => {
    const { client } = await signUpUser(baseUrl)
    const listed = await client.gql('agentChats', AGENT_CHATS_GQL, { input: { teamId } })
    assert.ok(listed.errors.length)
    const model = await client.gql('agentModel', AGENT_MODEL_GQL, { input: { teamId } })
    assert.match(model.errors[0]?.message, /don't have permission/)
    const models = await client.gql('agentModels', AGENT_MODELS_GQL, { input: { teamId } })
    assert.match(models.errors[0]?.message, /don't have permission/)
    const sent = await client.restPostJson(
      `/api/workspaces/${teamId}/agent/chats/${chatId}/messages`,
      { text: 'Hello' }
    )
    assert.strictEqual(sent.status, 400)
    assert.strictEqual(sent.body.message, "You don't have permission to access the workspace")
  })

  test('refuses messages without a session', async () => {
    const sent = await new E2EClient({ baseUrl }).restPostJson(
      `/api/workspaces/${teamId}/agent/chats/${chatId}/messages`,
      { text: 'Hello' }
    )
    assert.strictEqual(sent.status, 401)
  })

  test('says so when no AI model is chosen', async () => {
    for (const client of [owner, admin]) {
      const { data } = await client.gql('agentModel', AGENT_MODEL_GQL, { input: { teamId } })
      assert.deepStrictEqual(data, { agentModel: null })
      const models = await client.gqlOk('agentModels', AGENT_MODELS_GQL, { input: { teamId } })
      assert.deepStrictEqual(models, [])
    }
    const sent = await owner.restPostJson(
      `/api/workspaces/${teamId}/agent/chats/${chatId}/messages`,
      { text: 'Hello', model: { provider: 'openai', modelId: 'gpt-6-luna' } }
    )
    assert.strictEqual(sent.status, 400)
    assert.strictEqual(sent.body.message, 'Choose an AI model in the workspace settings first')
  })

  test('leaving or being removed clears only that member’s workspace chats', async () => {
    const { client, id: memberId } = await signUpUser(baseUrl)
    await seedTeamMember({ teamId, memberId, role: ROLE_ADMIN })
    for (const leave of [true, false]) {
      for (const title of ['First', 'Second']) {
        await client.gqlOk('createAgentChat', CREATE_AGENT_CHAT_GQL, { input: { teamId, title } })
      }
      if (leave) await client.gqlOk('leaveTeam', LEAVE_TEAM_GQL, { input: { teamId } })
      else
        await owner.gqlOk('removeTeamMember', REMOVE_TEAM_MEMBER_GQL, {
          input: { teamId, memberId }
        })
      await seedTeamMember({ teamId, memberId, role: ROLE_ADMIN })
      assert.deepStrictEqual(await titles(client), [])
      assert.deepStrictEqual(await titles(owner), ['Open forms'])
    }
  })

  test('deletes a chat', async () => {
    const { body: file } = await owner.uploadFile(
      `/api/workspaces/${teamId}/agent/chats/${chatId}/files`,
      { filename: 'questions.txt', contentType: 'text/plain', data: 'Your name?' }
    )
    assert.strictEqual((await owner.restGet(file.url)).text, 'Your name?')
    await owner.gqlOk('deleteAgentChat', DELETE_AGENT_CHAT_GQL, { input: { teamId, chatId } })
    assert.deepStrictEqual(await titles(owner), [])
    assert.notStrictEqual((await owner.restGet(file.url)).status, 200)
  })

  return suite
}
