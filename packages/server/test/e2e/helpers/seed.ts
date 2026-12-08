import { eq } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import mongoose from 'mongoose'
import { Pool } from 'pg'

import { DATABASE_DIALECT } from '@environments'

import { PgDatabase } from '../../../src/database/postgres'
import * as schema from '../../../src/database/schema'
import { PgUserRepository } from '../../../src/repository/user/pg-user.repository'

async function withPostgres<T>(work: (db: PgDatabase) => Promise<T>) {
  const pool = new Pool({
    connectionString:
      process.env.E2E_DATABASE_URL ||
      process.env.DATABASE_URL ||
      'postgresql://heyform:heyform@127.0.0.1:5433/heyform'
  })
  try {
    return await work(drizzle(pool, { schema }))
  } finally {
    await pool.end()
  }
}

interface ConnectOpts {
  mongoUri?: string
}

function resolveUri(opts: ConnectOpts): string {
  return (
    opts.mongoUri ??
    process.env.E2E_MONGO_URI ??
    process.env.MONGO_URI ??
    'mongodb://127.0.0.1:27018/heyform'
  )
}

export interface SeedTeamMemberInput {
  teamId: string
  memberId: string
  /** 0=OWNER, 1=ADMIN, 2=COLLABORATOR, 3=MEMBER */
  role: number
}

export async function seedTeamMember(input: SeedTeamMemberInput, opts: ConnectOpts = {}) {
  if (DATABASE_DIALECT === 'postgres')
    return withPostgres(async db => {
      const [team] = await db
        .select({ id: schema.teams.id })
        .from(schema.teams)
        .where(eq(schema.teams.uid, input.teamId))
      await db
        .insert(schema.teamMembers)
        .values({ teamId: team.id, memberId: BigInt(input.memberId), role: input.role })
        .onConflictDoUpdate({
          target: [schema.teamMembers.teamId, schema.teamMembers.memberId],
          set: { role: input.role, lastSeenAt: 0 }
        })
    })
  const connection = await mongoose.createConnection(resolveUri(opts)).asPromise()
  try {
    await connection.collection('teammembermodels').updateOne(
      { teamId: input.teamId, memberId: input.memberId },
      {
        $set: { teamId: input.teamId, memberId: input.memberId, role: input.role, lastSeenAt: 0 }
      },
      { upsert: true }
    )
  } finally {
    await connection.close()
  }
}

export async function seedProjectMember(
  input: { projectId: string; memberId: string },
  opts: ConnectOpts = {}
) {
  if (DATABASE_DIALECT === 'postgres')
    return withPostgres(async db => {
      const [project] = await db
        .select({ id: schema.projects.id })
        .from(schema.projects)
        .where(eq(schema.projects.uid, input.projectId))
      await db
        .insert(schema.projectMembers)
        .values({ projectId: project.id, memberId: BigInt(input.memberId) })
        .onConflictDoNothing()
    })
  const connection = await mongoose.createConnection(resolveUri(opts)).asPromise()
  try {
    await connection
      .collection('projectmembermodels')
      .updateOne(
        { projectId: input.projectId, memberId: input.memberId },
        { $set: { projectId: input.projectId, memberId: input.memberId } },
        { upsert: true }
      )
  } finally {
    await connection.close()
  }
}

export async function readStoredApiKey(id: string, opts: ConnectOpts = {}) {
  if (DATABASE_DIALECT === 'postgres')
    return withPostgres(async db => {
      const [row] = await db
        .select()
        .from(schema.apiKeys)
        .where(eq(schema.apiKeys.id, BigInt(id)))
      return row ? { ...row, id: String(row.id), ownerId: String(row.ownerId) } : null
    })
  const connection = await mongoose.createConnection(resolveUri(opts)).asPromise()
  try {
    return await connection.collection('apikeys').findOne({ _id: new mongoose.Types.ObjectId(id) })
  } finally {
    await connection.close()
  }
}

export async function setStoredApiKeyExpiry(id: string, expiresAt: number, opts: ConnectOpts = {}) {
  if (DATABASE_DIALECT === 'postgres')
    return withPostgres(async db => {
      return (
        await db
          .update(schema.apiKeys)
          .set({ expiresAt })
          .where(eq(schema.apiKeys.id, BigInt(id)))
      ).rowCount
    })
  const connection = await mongoose.createConnection(resolveUri(opts)).asPromise()
  try {
    const result = await connection
      .collection('apikeys')
      .updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: { expiresAt } })
    return result.matchedCount
  } finally {
    await connection.close()
  }
}

export async function deleteStoredUser(id: string, opts: ConnectOpts = {}) {
  if (DATABASE_DIALECT === 'postgres')
    return withPostgres(async db => {
      return Number(await new PgUserRepository(db).delete(id))
    })
  const connection = await mongoose.createConnection(resolveUri(opts)).asPromise()
  try {
    const result = await connection
      .collection('usermodels')
      .deleteOne({ _id: new mongoose.Types.ObjectId(id) })
    return result.deletedCount
  } finally {
    await connection.close()
  }
}

export async function setStoredUserStatus(
  id: string,
  status: { isBlocked: boolean; isDeletionScheduled: boolean },
  opts: ConnectOpts = {}
) {
  if (DATABASE_DIALECT === 'postgres')
    return withPostgres(async db => {
      return (
        await db
          .update(schema.users)
          .set(status)
          .where(eq(schema.users.id, BigInt(id)))
      ).rowCount
    })
  const connection = await mongoose.createConnection(resolveUri(opts)).asPromise()
  try {
    const result = await connection
      .collection('usermodels')
      .updateOne({ _id: new mongoose.Types.ObjectId(id) }, { $set: status })
    return result.matchedCount
  } finally {
    await connection.close()
  }
}
