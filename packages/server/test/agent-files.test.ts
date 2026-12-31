import { DeleteObjectCommand, S3Client } from '@aws-sdk/client-s3'
import { AGENT_FILES } from '@heyform-inc/shared-types-enums'
import type { FileUIPart, UIMessage } from 'ai'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { deflateRawSync } from 'node:zlib'
import 'reflect-metadata'

process.env.FORM_ENCRYPTION_KEY ||= 'test-form-encryption-key-32-chars'

const environments = require('../src/environments')
const { deleteAgentFiles, readAgentFile, saveAgentFile } = require('../src/agent/agent-file-store')
const { checkedFile, filePart, recentFiles } = require('../src/agent/agent-files')
const { docxText } = require('../src/agent/docx')
const { AgentChatService } = require('../src/agent/agent-chat.service')
const { FormService } = require('../src/service/form.service')
const { TeamService } = require('../src/service/team.service')
const { decryptBytes, encryptBytes } = require('../src/utils')

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(40)])
const PDF = Buffer.from('%PDF-1.7\n1 0 obj\n<< /Type /Page >>\n%%EOF')

function zip(files: Record<string, string | Buffer>, stored = false): Buffer {
  const parts: Buffer[] = []
  const list: Buffer[] = []
  let offset = 0
  for (const [name, content] of Object.entries(files)) {
    const data = stored ? Buffer.from(content as string) : deflateRawSync(content)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50)
    local.writeUInt16LE(stored ? 0 : 8, 8)
    local.writeUInt16LE(name.length, 26)
    // As Word writes them: the size isn't here, but in the list at the end
    const entry = Buffer.alloc(46)
    entry.writeUInt32LE(0x02014b50)
    entry.writeUInt16LE(stored ? 0 : 8, 10)
    entry.writeUInt32LE(data.length, 20)
    entry.writeUInt16LE(name.length, 28)
    entry.writeUInt32LE(offset, 42)
    parts.push(local, Buffer.from(name), data)
    list.push(entry, Buffer.from(name))
    offset += local.length + name.length + data.length
  }
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50)
  end.writeUInt16LE(Object.keys(files).length, 10)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...parts, ...list, end])
}

const word = (body: string) =>
  zip({
    '[Content_Types].xml': '<Types/>',
    'word/document.xml': `<?xml version="1.0"?><w:document><w:body>${body}</w:body></w:document>`
  })

function readsWordDocuments() {
  const run = (text: string) => `<w:r><w:t xml:space="preserve">${text}</w:t></w:r>`
  const cell = (text: string) => `<w:tc><w:p>${run(text)}</w:p></w:tc>`
  const file = word(
    `<w:p w:rsidR="1"><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr>${run('Visitor ')}${run('form &amp; caf&#233; &#x1F600;')}</w:p>` +
      '<w:p/>' +
      `<w:p><w:pPr><w:numPr><w:ilvl w:val="0"/><w:numId w:val="1"/></w:numPr></w:pPr>${run('Your name')}</w:p>` +
      `<w:p><w:r><w:t>One</w:t><w:tab/><w:t>Two</w:t><w:br/><w:t>Three</w:t></w:r></w:p>` +
      '<w:p><w:del><w:r><w:delText>Removed</w:delText></w:r></w:del></w:p>' +
      `<w:tbl><w:tr>${cell('Yes')}${cell('No')}</w:tr></w:tbl>` +
      `<mc:AlternateContent><mc:Choice>${run('Box')}</mc:Choice><mc:Fallback>${run('Box')}</mc:Fallback></mc:AlternateContent>`
  )
  const text = docxText(file)
  assert.match(text, /^Visitor form & café 😀\n+- Your name\nOne\tTwo\nThree\n/)
  assert.match(text, /Yes \| No \|/)
  assert.ok(!text.includes('Removed'))
  assert.equal(text.split('Box').length, 2)

  const stored = zip({ 'word/document2.xml': `<w:p>${run('Stored')}</w:p>` }, true)
  assert.equal(docxText(stored), 'Stored')

  // Unpacks to more than the memory allows
  const bomb = zip({ 'word/document.xml': Buffer.alloc(40 * 1024 * 1024, 32) })
  assert.ok(bomb.length < 100_000)
  assert.equal(docxText(bomb), undefined)
  // Crafted documents with many unclosed or repeated tags still read in linear time
  const n = 100_000
  for (const body of [
    '<mc:Fallback>'.repeat(n),
    '<w:t '.repeat(n * 2),
    '<w:tc><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc>'.repeat(n)
  ]) {
    const startedAt = Date.now()
    docxText(word(body))
    const took = Date.now() - startedAt
    assert.ok(took < 2000, `${body.slice(0, 13)}… took ${took}ms`)
  }

  for (const damaged of [
    Buffer.alloc(0),
    Buffer.from('PK'),
    file.subarray(0, 100),
    file.subarray(-60),
    zip({ 'xl/workbook.xml': '<workbook/>' })
  ])
    assert.equal(docxText(damaged), undefined)
}

function checksFiles() {
  const typeOf = (name: string, content: Buffer | string) =>
    checkedFile(name, Buffer.from(content as string)).mediaType
  assert.equal(typeOf('Logo.PNG', PNG), 'image/png')
  assert.equal(typeOf('form.pdf', PDF), 'application/pdf')
  assert.equal(typeOf('questions.txt', 'Your name?'), 'text/plain')
  assert.equal(typeOf('questions.md', '# Naïve 日本'), 'text/markdown')
  // As Excel saves it
  assert.equal(typeOf('list.csv', Buffer.from('\ufeffa;b', 'utf16le')), 'text/csv')
  assert.match(typeOf('form.docx', word('<w:p><w:r><w:t>Hi</w:t></w:r></w:p>')), /wordprocessingml/)
  assert.equal(checkedFile('Fragebögen 日本.txt', Buffer.from('x')).filename, 'Fragebögen 日本.txt')
  assert.ok(!checkedFile('../../etc/a.txt', Buffer.from('x')).filename.includes('/'))

  for (const [name, content, message] of [
    ['run.exe', 'MZ', /can't be attached/],
    ['logo.svg', '<svg/>', /can't be attached/],
    ['noextension', 'x', /can't be attached/],
    ['fake.png', PDF, /damaged, or isn't/],
    ['fake.pdf', PNG, /damaged, or isn't/],
    ['fake.txt', PNG, /damaged, or isn't/],
    ['zeros.txt', 'a\0b', /damaged, or isn't/],
    ['fake.docx', 'Hello', /damaged, or isn't/],
    ['empty.txt', '  \n', /no text/],
    ['empty.docx', word('<w:p/>'), /no text/],
    ['long.txt', 'a'.repeat(200_001), /too much text/]
  ] as [string, Buffer | string, RegExp][])
    assert.throws(() => typeOf(name, content), message, name)
}

function encryptsBytes() {
  const encrypted = encryptBytes(PNG, 'key')
  assert.deepEqual(Buffer.from(decryptBytes(encrypted, 'key')), PNG)
  assert.notDeepEqual(encryptBytes(PNG, 'key'), encrypted)
  assert.throws(() => decryptBytes(encrypted, 'other'))
  encrypted[encrypted.length - 1] ^= 1
  assert.throws(() => decryptBytes(encrypted, 'key'))
}

const chat = { teamId: 'files_test', userId: 'ann', chatId: 'one' }
const file = { filename: 'Logo é.png', mediaType: 'image/png', bytes: PNG }
const ID = 'abcdefghijkl'

// The same on the disk and on S3
async function keepsFiles(count: () => number) {
  const others = [
    { ...chat, chatId: 'two' },
    // Starts with the ID of another
    { ...chat, chatId: 'one2' },
    { ...chat, userId: 'bob' },
    { ...chat, teamId: 'files_test2' }
  ]
  for (const each of [chat, ...others]) await saveAgentFile(each, ID, file)
  assert.equal(count(), 5)
  assert.deepEqual(await readAgentFile(chat, ID), file)
  assert.equal(await readAgentFile(chat, 'missing_file'), null)
  assert.equal(await readAgentFile({ ...chat, userId: 'eve' }, ID), null)
  for (const id of ['../two/abcdefghijkl', '', 'a/b', '.'.repeat(12)])
    assert.equal(await readAgentFile(chat, id), null)

  await deleteAgentFiles(chat)
  assert.equal(await readAgentFile(chat, ID), null)
  for (const each of others) assert.deepEqual(await readAgentFile(each, ID), file)
  await deleteAgentFiles({ teamId: chat.teamId, userId: 'ann' })
  assert.equal(count(), 2)
  await deleteAgentFiles({ teamId: chat.teamId })
  assert.deepEqual(await readAgentFile(others[3], ID), file)
  await deleteAgentFiles({ teamId: 'files_test2' })
  assert.equal(count(), 0)
  // Nothing there anymore
  await deleteAgentFiles(chat)
}

async function keepsFilesOnTheDisk() {
  const root = resolve(environments.UPLOAD_DIR, '.private/agent')
  const saved = () =>
    ['files_test', 'files_test2'].flatMap(team =>
      existsSync(join(root, team))
        ? readdirSync(join(root, team), { recursive: true, withFileTypes: true }).filter(entry =>
            entry.isFile()
          )
        : []
    )
  try {
    await saveAgentFile(chat, ID, file)
    const onDisk = readFileSync(join(root, 'files_test/ann/one', ID))
    assert.ok(!onDisk.includes('PNG') && !onDisk.includes('Logo'))
    await deleteAgentFiles(chat)
    await keepsFiles(() => saved().length)
  } finally {
    for (const team of ['files_test', 'files_test2'])
      rmSync(join(root, team), { recursive: true, force: true })
  }
}

async function keepsFilesOnS3() {
  const names = ['ENDPOINT', 'REGION', 'BUCKET', 'ACCESS_KEY_ID', 'SECRET_ACCESS_KEY']
  const before = Object.fromEntries(names.map(name => [`S3_${name}`, environments[`S3_${name}`]]))
  const { send } = S3Client.prototype
  const bucket = new Map<string, Buffer>()
  const puts: any[] = []
  let failure: Error | undefined
  Object.assign(environments, Object.fromEntries(names.map(name => [`S3_${name}`, 'test'])))
  S3Client.prototype.send = async function ({ input, constructor }: any) {
    if (failure) throw failure
    if (constructor.name === 'PutObjectCommand') {
      puts.push(input)
      bucket.set(input.Key, Buffer.from(input.Body))
    } else if (constructor.name === 'GetObjectCommand') {
      const body = bucket.get(input.Key)
      if (!body) throw Object.assign(new Error('Missing'), { name: 'NoSuchKey' })
      return { Body: { transformToByteArray: async () => new Uint8Array(body) } }
    } else if (constructor === DeleteObjectCommand) bucket.delete(input.Key)
    else {
      // One at a time, to go through the pages
      const keys = [...bucket.keys()].sort().filter(key => key.startsWith(input.Prefix))
      const next = keys.find(key => key > (input.ContinuationToken ?? ''))
      return { Contents: next && [{ Key: next }], NextContinuationToken: next }
    }
    return {}
  } as any
  try {
    await keepsFiles(() => bucket.size)
    // Nothing makes them public, and nobody could read them if the whole bucket is
    assert.ok(puts.every(put => put.ACL === undefined && !put.Body.includes('PNG')))
    assert.equal(puts[0].Key, `.private/agent/files_test/ann/one/${ID}`)

    failure = new Error('AccessDenied at internal.example')
    const isPlain = (error: Error) => !error.message.includes('internal')
    await assert.rejects(saveAgentFile(chat, ID, file), isPlain)
    await assert.rejects(readAgentFile(chat, ID), isPlain)
    await deleteAgentFiles(chat)
  } finally {
    S3Client.prototype.send = send
    Object.assign(environments, before)
  }
}

// Whatever takes a chat along takes its files too, and nothing else
async function deletesFilesWithTheChat() {
  const teamId = 'files_test'
  const chats = [
    { teamId, userId: 'ann', chatId: 'general' },
    { teamId, userId: 'ann', chatId: 'form' },
    { teamId, userId: 'bob', chatId: 'form2' },
    { teamId, userId: 'bob', chatId: 'restored' }
  ]
  const left = async () => {
    const found = await Promise.all(chats.map(each => readAgentFile(each, ID)))
    return chats.filter((_, at) => found[at]).map(({ chatId }) => chatId)
  }
  try {
    for (const each of chats) await saveAgentFile(each, ID, file)
    let isDeleted = false
    const repo = {
      delete: async () => isDeleted,
      deleteAll: async () => {},
      // As the database deletes them along with the form
      findByForms: async () =>
        chats.slice(isDeleted ? 3 : 1).map(({ chatId, ...owner }) => ({ ...owner, id: chatId }))
    }

    const agentChats = new AgentChatService(repo)
    assert.equal(await agentChats.delete({ teamId, userId: 'ann' }, 'general'), false)
    assert.equal((await left()).length, 4)
    isDeleted = true
    await agentChats.delete({ teamId, userId: 'ann' }, 'general')
    assert.deepEqual(await left(), ['form', 'form2', 'restored'])

    isDeleted = false
    const deleteTrashed = async () => (isDeleted = true)
    const forms = new FormService({ deleteTrashed }, null, null, null, null, repo)
    assert.equal(await forms.delete('form'), true)
    assert.deepEqual(await left(), ['restored'])

    await saveAgentFile(chats[0], ID, file)
    const teams = new TeamService(
      { deleteMembers: async () => true, delete: async () => true },
      { findAllInTeam: async () => [], deleteAllMemberProjects: async () => {} },
      null,
      repo
    )
    await teams.deleteMemberRecord(teamId, 'bob')
    assert.deepEqual(await left(), ['general'])
    await teams.delete(teamId)
    assert.deepEqual(await left(), [])
  } finally {
    await deleteAgentFiles({ teamId })
  }
}

function dropsOldFilesInLargeSteps() {
  const question = (id: string, size: number): UIMessage => ({
    id,
    role: 'user',
    parts: [filePart(chat, id, { ...file, filename: id, bytes: { length: size } })]
  })
  const kept = (messages: UIMessage[]) =>
    [...recentFiles(messages)].map((part: FileUIPart) => part.filename)

  const many = Array.from({ length: 45 }, (_, at) => question(`q${at}`, 1000))
  const firsts = many.map((_, at) => kept(many.slice(0, at + 1))[0])
  assert.equal(firsts[19], 'q0')
  assert.equal(firsts[20], 'q11')
  assert.equal(new Set(firsts).size, 4)

  const large = Array.from({ length: 9 }, (_, at) => question(`q${at}`, 3 * 1024 * 1024))
  assert.deepEqual(kept(large.slice(0, 4)), ['q0', 'q1', 'q2', 'q3'])
  assert.deepEqual(kept(large.slice(0, 5)), ['q3', 'q4'])
  assert.deepEqual(kept(large.slice(0, 6)), ['q3', 'q4', 'q5'])
  // The files of the last question always go along
  const full = question('full', AGENT_FILES.maxTotalSize)
  assert.deepEqual(kept([...large, full]), ['full'])
}

async function run() {
  readsWordDocuments()
  checksFiles()
  encryptsBytes()
  await keepsFilesOnTheDisk()
  await keepsFilesOnS3()
  await deletesFilesWithTheChat()
  dropsOldFilesInLargeSteps()
  console.log('Agent file tests passed')
}

run().catch(error => {
  console.error(error)
  process.exitCode = 1
})
