import { FormStatusEnum } from '@heyform-inc/shared-types-enums'
import type { UIMessage } from 'ai'
import mongoose from 'mongoose'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { Pool } from 'pg'
import 'reflect-metadata'

import { MysqlUidResolver } from '../../src/database/mysql/uid-resolver'
import { UidResolver } from '../../src/database/uid-resolver'
import { DATABASE_URL, MONGO_URI } from '@environments'
import {
  AgentChatModel,
  AgentChatSchema,
  FormModel,
  FormSchema,
  TeamInvitationModel,
  TeamInvitationSchema,
  TeamMemberModel,
  TeamMemberSchema,
  TeamModel,
  TeamSchema,
  UserActivityModel,
  UserActivitySchema,
  UserModel,
  UserSchema,
  UserSocialAccountModel,
  UserSocialAccountSchema
} from '@model'

import * as my from '../../src/database/mysql/schema'
import { openPostgres } from '../../src/database/postgres'
import { forms, projects, teams, users } from '../../src/database/schema'
import { AgentChatRepository } from '../../src/repository/agent-chat/agent-chat.repository'
import { MongoAgentChatRepository } from '../../src/repository/agent-chat/mongo-agent-chat.repository'
import { MysqlAgentChatRepository } from '../../src/repository/agent-chat/mysql-agent-chat.repository'
import { PgAgentChatRepository } from '../../src/repository/agent-chat/pg-agent-chat.repository'
import { FormRepository } from '../../src/repository/form/form.repository'
import { MongoFormRepository } from '../../src/repository/form/mongo-form.repository'
import { MysqlFormRepository } from '../../src/repository/form/mysql-form.repository'
import { PgFormRepository } from '../../src/repository/form/pg-form.repository'
import { MongoTeamRepository } from '../../src/repository/team/mongo-team.repository'
import { MysqlTeamRepository } from '../../src/repository/team/mysql-team.repository'
import { PgTeamRepository } from '../../src/repository/team/pg-team.repository'
import { TeamRepository } from '../../src/repository/team/team.repository'
import { MongoUserRepository } from '../../src/repository/user/mongo-user.repository'
import { MysqlUserRepository } from '../../src/repository/user/mysql-user.repository'
import { PgUserRepository } from '../../src/repository/user/pg-user.repository'
import { UserRepository } from '../../src/repository/user/user.repository'
import { withMysql } from './mysql'

const pause = () => new Promise(resolve => setTimeout(resolve, 5))

interface Fixture {
  chats: AgentChatRepository
  userRepo: Pick<UserRepository, 'delete'>
  teamRepo: Pick<TeamRepository, 'delete'>
  formRepo: Pick<FormRepository, 'deleteTrashed'>
  // In the trash of the second workspace
  formIds: string[]
  userIds: string[]
  teamIds: string[]
}

// Chats about a form are listed with it instead of on the Agent page, and go when it goes.
async function formContract({ chats, formRepo, formIds, userIds, teamIds }: Fixture) {
  const owner = { userId: userIds[0], teamId: teamIds[1] }
  const titles = async (formId?: string, who = owner) =>
    (await chats.findAll(who, 10, formId)).map(chat => chat.title)
  const general = await chats.create(owner, 'General')
  const first = await chats.create(owner, 'First form', formIds[0])
  const second = await chats.create(owner, 'Second form', formIds[1])
  const other = { ...owner, userId: userIds[1] }
  const third = await chats.create(other, 'Of someone else', formIds[0])

  assert.deepEqual(await titles(), ['General'])
  assert.deepEqual(await titles(formIds[0]), ['First form'])
  assert.deepEqual(await titles(formIds[1]), ['Second form'])
  assert.deepEqual(await titles('missing'), [])
  assert.deepEqual(await titles(formIds[0], { ...owner, teamId: teamIds[0] }), [])
  assert.equal((await chats.findById(owner, first)).formId, formIds[0])
  assert.equal((await chats.findById(owner, general)).formId, undefined)

  const about = async (...ids: string[]) =>
    (await chats.findByForms(ids)).sort((a, b) => a.id.localeCompare(b.id))
  const sorted = (rows: any[]) => rows.sort((a, b) => a.id.localeCompare(b.id))
  assert.deepEqual(
    await about(formIds[0]),
    sorted([
      { ...owner, id: first },
      { ...other, id: third }
    ])
  )
  assert.equal((await about(...formIds)).length, 3)
  assert.deepEqual(await about(), [])
  assert.deepEqual(await about('missing'), [])

  assert.equal(await formRepo.deleteTrashed([formIds[0]]), true)
  assert.deepEqual(await about(...formIds), [{ ...owner, id: second }])
  assert.equal(await chats.findById(owner, first), null)
  assert.deepEqual(await titles(formIds[1]), ['Second form'])
  assert.equal(await formRepo.deleteTrashed([formIds[1]]), true)
  assert.equal(await chats.delete(owner, general), true)
}

async function contract(fixture: Fixture) {
  const { chats, userRepo, teamRepo, userIds, teamIds } = fixture
  await formContract(fixture)

  const owner = { userId: userIds[0], teamId: teamIds[0] }
  const others = [
    { ...owner, userId: userIds[1] },
    { ...owner, teamId: teamIds[1] },
    { ...owner, teamId: 'missing' },
    { ...owner, userId: 'invalid' }
  ]
  assert.deepEqual(await chats.findAll(owner, 10), [])

  const first = await chats.create(owner, 'First')
  await pause()
  const second = await chats.create(owner, 'Second')
  const created = await chats.findById(owner, first)
  assert.deepEqual(created.messages, [])
  assert.ok(created.updatedAt instanceof Date)
  const titles = async (limit = 10) => (await chats.findAll(owner, limit)).map(c => c.title)
  assert.deepEqual(await titles(), ['Second', 'First'])
  assert.equal('messages' in (await chats.findAll(owner, 1))[0], false)

  // The key order, empty objects, dots, dollar signs and null characters all survive.
  const messages = [
    {
      id: 'm1',
      role: 'user',
      parts: [{ type: 'text', text: 'héllo \u0000 👋' }],
      metadata: { z: 1, a: {}, 'b.c': 2, $d: [null] }
    }
  ] as unknown as UIMessage[]
  await pause()
  assert.equal(await chats.saveMessages(owner, first, messages), true)
  const saved = await chats.findById(owner, first)
  assert.equal(JSON.stringify(saved.messages), JSON.stringify(messages))
  assert.deepEqual(await titles(), ['First', 'Second'])
  assert.deepEqual(await titles(1), ['First'])

  // Renaming doesn't move a chat up the list.
  await pause()
  assert.equal(await chats.rename(owner, second, 'Renamed'), true)
  assert.deepEqual(await titles(), ['First', 'Renamed'])

  // Nobody else reaches it, in this workspace or another.
  for (const other of others) {
    assert.deepEqual(await chats.findAll(other, 10), [])
    assert.equal(await chats.findById(other, first), null)
    assert.equal(await chats.rename(other, first, 'Taken'), false)
    assert.equal(await chats.saveMessages(other, first, []), false)
    assert.equal(await chats.delete(other, first), false)
  }
  assert.equal(await chats.findById(owner, 'invalid'), null)
  assert.equal(await chats.delete(owner, second), true)
  assert.equal(await chats.delete(owner, second), false)
  assert.deepEqual(await titles(), ['First'])

  // Deleting a workspace or an account takes its chats along, and only those.
  const elsewhere = { userId: userIds[1], teamId: teamIds[1] }
  const kept = await chats.create(elsewhere, 'Kept')
  const removed = await chats.create({ ...elsewhere, userId: userIds[0] }, 'Removed')
  assert.equal(await teamRepo.delete(teamIds[0]), true)
  assert.equal(await chats.findById(owner, first), null)
  assert.equal(await userRepo.delete(userIds[0]), true)
  assert.equal(await chats.findById({ ...elsewhere, userId: userIds[0] }, removed), null)
  assert.equal((await chats.findById(elsewhere, kept)).title, 'Kept')
}

async function mongo(name: string) {
  const conn = await mongoose
    .createConnection(MONGO_URI || 'mongodb://localhost:27017', {
      dbName: name,
      serverSelectionTimeoutMS: 5000
    })
    .asPromise()
  try {
    const userModel = conn.model(UserModel.name, UserSchema)
    const teamModel = conn.model(TeamModel.name, TeamSchema)
    const accounts = await userModel.create([{ name: 'One' }, { name: 'Two' }])
    // The accounts own no workspace here, since an owner can't be deleted.
    const spaces = await teamModel.create(
      ['One', 'Two'].map(name => ({ name, ownerId: new mongoose.Types.ObjectId().toString() }))
    )
    const formModel = conn.model(FormModel.name, FormSchema)
    const formIds = ['one', 'two']
    await formModel.create(
      formIds.map(id => ({
        _id: id,
        teamId: spaces[1].id,
        memberId: accounts[0].id,
        projectId: 'project',
        name: id,
        status: FormStatusEnum.TRASH
      }))
    )
    await contract({
      formRepo: new MongoFormRepository(formModel),
      formIds,
      chats: new MongoAgentChatRepository(conn.model(AgentChatModel.name, AgentChatSchema)),
      userRepo: new MongoUserRepository(
        userModel,
        conn.model(UserActivityModel.name, UserActivitySchema),
        conn.model(UserSocialAccountModel.name, UserSocialAccountSchema)
      ),
      teamRepo: new MongoTeamRepository(
        teamModel,
        conn.model(TeamMemberModel.name, TeamMemberSchema),
        conn.model(TeamInvitationModel.name, TeamInvitationSchema)
      ),
      userIds: accounts.map(user => user.id),
      teamIds: spaces.map(team => team.id)
    })
  } finally {
    try {
      await conn.dropDatabase()
    } finally {
      await conn.close()
    }
  }
}

async function postgres(name: string) {
  const url = new URL(DATABASE_URL || 'postgresql://heyform:heyform@localhost:5432/heyform')
  const admin = new Pool({ connectionString: url.href })
  try {
    await admin.query('CREATE DATABASE ' + name)
    url.pathname = '/' + name
    const pool = new Pool({ connectionString: url.href })
    try {
      const db = await openPostgres(pool)
      const uids = new UidResolver(db)
      const rows = await db
        .insert(users)
        .values([{ name: 'One' }, { name: 'Two' }, { name: 'Owner' }])
        .returning()
      const spaces = await db
        .insert(teams)
        .values(['One', 'Two'].map(name => ({ name, ownerId: rows[2].id })))
        .returning()
      const teamId = spaces[1].id
      const [project] = await db.insert(projects).values({ teamId, name: 'Project' }).returning()
      const trashed = { teamId, projectId: project.id, status: FormStatusEnum.TRASH }
      const formRows = await db.insert(forms).values([trashed, trashed]).returning()
      await contract({
        formRepo: new PgFormRepository(db, uids),
        formIds: formRows.map(form => form.uid),
        chats: new PgAgentChatRepository(db, uids),
        userRepo: new PgUserRepository(db),
        teamRepo: new PgTeamRepository(db, uids),
        userIds: rows.map(row => String(row.id)),
        teamIds: spaces.map(team => team.uid)
      })
    } finally {
      await pool.end()
      await admin.query('DROP DATABASE ' + name)
    }
  } finally {
    await admin.end()
  }
}

export async function runAgentChatContracts() {
  const name = 'agent_chat_' + randomUUID().replace(/-/g, '')
  await mongo(name)
  await postgres(name)
  await withMysql('agent_chat', async db => {
    const uids = new MysqlUidResolver(db)
    const ids: bigint[] = []
    for (const name of ['One', 'Two', 'Owner'])
      ids.push((await db.insert(my.users).values({ name }).$returningId())[0].id)
    for (const uid of ['one', 'two'])
      await db.insert(my.teams).values({ uid, name: uid, ownerId: ids[2] })
    const teamId = await uids.resolve('teams', 'two')
    const [{ id: projectId }] = await db
      .insert(my.projects)
      .values({ teamId, uid: 'project', name: 'Project' })
      .$returningId()
    const formIds = ['form1', 'form2']
    for (const uid of formIds)
      await db.insert(my.forms).values({ uid, teamId, projectId, status: FormStatusEnum.TRASH })
    await contract({
      formRepo: new MysqlFormRepository(db, uids),
      formIds,
      chats: new MysqlAgentChatRepository(db, uids),
      userRepo: new MysqlUserRepository(db),
      teamRepo: new MysqlTeamRepository(db, uids),
      userIds: ids.map(String),
      teamIds: ['one', 'two']
    })
  })
  console.log('Agent chat contracts passed on MongoDB, PostgreSQL, MySQL and MariaDB')
}

if (require.main === module)
  runAgentChatContracts().catch(error => {
    console.error(error)
    process.exitCode = 1
  })
