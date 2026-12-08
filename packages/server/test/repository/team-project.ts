import mongoose from 'mongoose'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { setTimeout as delay } from 'node:timers/promises'
import { Pool } from 'pg'
import 'reflect-metadata'

import { UidResolver } from '../../src/database/uid-resolver'
import { DATABASE_URL, MONGO_URI } from '@environments'
import {
  ProjectMemberModel,
  ProjectMemberSchema,
  ProjectModel,
  ProjectSchema,
  TeamInvitationModel,
  TeamInvitationSchema,
  TeamMemberModel,
  TeamMemberSchema,
  TeamModel,
  TeamSchema,
  getTeamOwnerIds
} from '@model'

import { DuplicateKeyError } from '../../src/database/duplicate-key-error'
import { openPostgres } from '../../src/database/postgres'
import {
  apiKeyWorkspaces,
  apiKeys,
  brandKits,
  integrationConnections,
  users
} from '../../src/database/schema'
import { MongoProjectRepository } from '../../src/repository/project/mongo-project.repository'
import { PgProjectRepository } from '../../src/repository/project/pg-project.repository'
import { ProjectRepository } from '../../src/repository/project/project.repository'
import { MongoTeamRepository } from '../../src/repository/team/mongo-team.repository'
import { PgTeamRepository } from '../../src/repository/team/pg-team.repository'
import { TeamRepository } from '../../src/repository/team/team.repository'

export async function teamProjectContract(
  teams: TeamRepository,
  projects: ProjectRepository,
  owner: string,
  guest: string
) {
  const id = await teams.create({
    name: 'Zebra',
    ownerId: owner,
    inviteCode: 'active',
    inviteCodeExpireAt: 10
  })
  const other = await teams.create({
    name: 'Apple',
    ownerId: guest,
    ownerIds: [guest, owner],
    inviteCodeExpireAt: 0
  })
  assert.deepEqual(await teams.findByIds(['missing']), [])
  const [team] = await teams.findByIds([id])
  assert.equal(team.id, id)
  assert.deepEqual(getTeamOwnerIds(team), [owner])
  assert.equal((await teams.findJoinableByInvite(id, 'active', 9))?.id, id)
  assert.equal(await teams.findJoinableByInvite(id, 'active', 10), null)
  assert.equal(await teams.findJoinableByInvite(id, 'bad', 0), null)
  assert.deepEqual(
    (await teams.findWithExpiredInviteCodes(0)).map(t => t.id),
    [other]
  )
  await assert.rejects(
    teams.create({ name: 'Duplicate', ownerId: owner, inviteCode: 'active' }),
    DuplicateKeyError
  )
  assert.equal(await teams.update([id], { allowJoinByInviteLink: false }), true)
  assert.equal(await teams.findJoinableByInvite(id, 'active', 0), null)
  assert.equal(await teams.update(['missing'], { name: 'x' }), false)
  assert.deepEqual(await teams.findForMember(owner, false), [])
  assert.deepEqual(
    (await teams.findForMember(owner, true)).map(t => t.id),
    [other, id]
  )
  assert.equal(await teams.replaceOwners(team, [owner, guest]), true)
  assert.equal(await teams.replaceOwners(team, [guest]), false)
  assert.deepEqual(getTeamOwnerIds((await teams.findByIds([id]))[0]), [owner, guest])
  const first = await teams.createMember({ teamId: id, memberId: owner, role: 0 })
  const second = await teams.createMember({ teamId: id, memberId: guest, role: 1 })
  await assert.rejects(
    teams.createMember({ teamId: id, memberId: owner, role: 0 }),
    DuplicateKeyError
  )
  assert.deepEqual(
    (await teams.members([id])).map(m => m.id),
    [second, first]
  )
  assert.deepEqual(await teams.members([id], 'invalid'), [])
  assert.equal(await teams.updateMember(id, guest, { lastSeenAt: 25 }), true)
  assert.equal((await teams.members([id], guest))[0].lastSeenAt, 25)
  assert.deepEqual(await teams.counts([id]), [{ teamId: id, count: 2 }])
  assert.equal(await teams.deleteMembers(id, 'invalid'), false)
  assert.equal(await teams.deleteMembers(id, owner), true)
  const [invite] = await teams.createInvitations(id, ['x@example.test', 'y@example.test'], 100)
  assert.equal((await teams.findInvitationById(invite.id))?.teamId, id)
  assert.equal(await teams.findInvitationById('invalid'), null)
  assert.deepEqual(
    (await teams.findInvitations(id, [invite.email])).map(i => i.id),
    [invite.id]
  )
  await assert.rejects(teams.createInvitations(id, [invite.email], 100), DuplicateKeyError)
  assert.equal(await teams.deleteInvitation('invalid'), false)
  assert.equal(await teams.deleteInvitation(invite.id), true)
  const a = await projects.create({ teamId: id, name: 'a', ownerId: owner })
  // Mongo's createdAt has millisecond precision. Exercise newest-first with distinct times.
  await delay(2)
  const b = await projects.create({ teamId: id, name: 'b', ownerId: guest })
  assert.equal((await projects.findDefaultInTeam(id))?.id, a)
  assert.equal(await projects.findDefaultInTeam('missing'), null)
  assert.deepEqual(
    (await projects.findInTeams([id])).map(p => p.id),
    [b, a]
  )
  assert.deepEqual(
    (await projects.findInTeams([id], [a])).map(p => p.id),
    [a]
  )
  assert.deepEqual(
    (await projects.findAccessible([other], [id], [b])).map(p => p.id),
    [b]
  )
  assert.equal(await projects.update(a, { name: 'updated' }), true)
  assert.equal((await projects.findById(a))?.name, 'updated')
  assert.equal(await projects.findById('missing'), null)
  const [member] = await projects.addMembers([{ projectId: a, memberId: guest }])
  assert.deepEqual(await projects.members([a], guest), [member])
  assert.deepEqual(await projects.members([a], 'bad'), [])
  assert.equal(await projects.memberCount(a), 1)
  assert.deepEqual(await projects.findProjectsByMemberId(guest), [a])
  assert.deepEqual(await projects.findProjectsByMemberId('bad'), [])
  await assert.rejects(projects.addMembers([{ projectId: a, memberId: guest }]), DuplicateKeyError)
  assert.equal(await projects.deleteMembers([a], ['invalid']), false)
  assert.equal(await projects.deleteMembers([a], [guest]), true)
  await projects.addMembers([{ projectId: b, memberId: guest }])
  assert.equal(await projects.delete(b), true)
  assert.equal(await projects.delete(b), false)
  assert.deepEqual(await projects.members([b]), [])
  await projects.delete(a)
  assert.equal(await teams.delete(id), true)
  assert.equal(await teams.delete(id), false)
  assert.deepEqual(await teams.findInvitations(id), [])
  assert.deepEqual(await teams.members([id]), [])
}
export async function runTeamProjectRepositoryTests() {
  const name = 'b2_' + randomUUID().replace(/-/g, '')
  const conn = await mongoose
    .createConnection(MONGO_URI || 'mongodb://127.0.0.1:27017', {
      dbName: name,
      serverSelectionTimeoutMS: 3000
    })
    .asPromise()
  try {
    const team = conn.model(TeamModel.name, TeamSchema)
    const member = conn.model(TeamMemberModel.name, TeamMemberSchema)
    const invite = conn.model(TeamInvitationModel.name, TeamInvitationSchema)
    const project = conn.model(ProjectModel.name, ProjectSchema)
    const relation = conn.model(ProjectMemberModel.name, ProjectMemberSchema)
    await Promise.all([team.init(), member.init(), invite.init(), project.init(), relation.init()])
    const teamRepo = new MongoTeamRepository(team, member, invite)
    const legacy = await teamRepo.create({
      name: 'Legacy',
      ownerId: String(new mongoose.Types.ObjectId())
    })
    await team.collection.updateOne({ _id: legacy }, { $unset: { inviteCodeExpireAt: 1 } })
    assert.deepEqual(
      (await teamRepo.findWithExpiredInviteCodes(0)).map(row => row.id),
      [legacy]
    )
    await teamRepo.delete(legacy)
    await teamProjectContract(
      teamRepo,
      new MongoProjectRepository(project, relation),
      String(new mongoose.Types.ObjectId()),
      String(new mongoose.Types.ObjectId())
    )
  } finally {
    try {
      await conn.dropDatabase()
    } finally {
      await conn.close()
    }
  }
  const url = new URL(DATABASE_URL || 'postgresql://heyform:heyform@localhost:5432/heyform')
  const admin = new Pool({ connectionString: url.href })
  try {
    await admin.query('CREATE DATABASE ' + name)
    try {
      url.pathname = '/' + name
      const pool = new Pool({ connectionString: url.href })
      try {
        const db = await openPostgres(pool)
        const uids = new UidResolver(db)
        const [a, b] = await db
          .insert(users)
          .values([{ name: 'a' }, { name: 'b' }])
          .returning()
        const teamRepo = new PgTeamRepository(db, uids)
        const projectRepo = new PgProjectRepository(db, uids)
        await assert.rejects(
          teamRepo.create({ name: 'Ownerless', ownerId: String(a.id), ownerIds: [] }),
          /at least one owner/
        )
        const uid = await teamRepo.create({
          name: 'Rollback',
          ownerId: String(a.id),
          ownerIds: [String(a.id)]
        })
        await teamRepo.createMember({ teamId: uid, memberId: String(a.id), role: 0 })
        const [invitation] = await teamRepo.createInvitations(uid, ['rollback@example.test'], 10)
        const project = await projectRepo.create({
          teamId: uid,
          name: 'Retained',
          ownerId: String(a.id)
        })
        await assert.rejects(
          teamRepo.delete(uid),
          (error: { cause?: { code?: string } }) => error.cause?.code === '23503'
        )
        assert.equal((await teamRepo.members([uid])).length, 1)
        assert.equal((await teamRepo.findInvitationById(invitation.id))?.teamId, uid)
        const [retained] = await teamRepo.findByIds([uid])
        assert.deepEqual(retained.ownerIds, [String(a.id)])
        await assert.rejects(
          teamRepo.replaceOwners(retained, [String(b.id), String(b.id)]),
          DuplicateKeyError
        )
        assert.deepEqual((await teamRepo.findByIds([uid]))[0].ownerIds, retained.ownerIds)
        const teamId = await uids.resolve('teams', uid)
        await db.insert(brandKits).values({ teamId })
        await db
          .insert(integrationConnections)
          .values({ teamId, createdBy: b.id, provider: 'test', accountId: 'test' })
        const [key] = await db
          .insert(apiKeys)
          .values({
            name: 'selected',
            ownerId: b.id,
            tokenHash: 'test',
            scopes: [],
            workspaceAccess: 'selected'
          })
          .returning()
        await db.insert(apiKeyWorkspaces).values({ apiKeyId: key.id, workspaceId: teamId })
        await projectRepo.delete(project)
        assert.equal(await teamRepo.delete(uid), true)
        for (const table of [brandKits, integrationConnections, apiKeyWorkspaces])
          assert.deepEqual(await db.select().from(table), [])
        assert.equal((await db.select().from(apiKeys))[0].workspaceAccess, 'selected')
        await teamProjectContract(teamRepo, projectRepo, String(a.id), String(b.id))
      } finally {
        await pool.end()
      }
    } finally {
      await admin.query('DROP DATABASE ' + name)
    }
  } finally {
    await admin.end()
  }
}
if (require.main === module)
  runTeamProjectRepositoryTests().catch(error => {
    console.error(error)
    process.exitCode = 1
  })
