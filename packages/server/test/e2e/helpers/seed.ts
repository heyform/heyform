import { eq, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/node-postgres'
import mongoose from 'mongoose'
import { Pool } from 'pg'

import { DATABASE_DIALECT } from '@environments'

import { MysqlDatabase, createMysqlPool, openMysql } from '../../../src/database/mysql'
import * as my from '../../../src/database/mysql/schema'
import { PgDatabase } from '../../../src/database/postgres'
import * as schema from '../../../src/database/schema'
import { MysqlUserRepository } from '../../../src/repository/user/mysql-user.repository'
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

// The server under test owns migrations.
async function withMysql<T>(work: (db: MysqlDatabase) => Promise<T>) {
  const pool = createMysqlPool(
    process.env.E2E_DATABASE_URL ||
      process.env.DATABASE_URL ||
      'mysql://heyform:heyform@127.0.0.1:3308/heyform?allowPublicKeyRetrieval=true'
  )
  try {
    return await work(await openMysql(pool, { runMigrations: false }))
  } finally {
    await pool.end()
  }
}

const affectedRows = ([result]: [{ affectedRows: number }, ...unknown[]]) => result.affectedRows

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
  if (DATABASE_DIALECT === 'mysql')
    return withMysql(async db => {
      const [team] = await db
        .select({ id: my.teams.id })
        .from(my.teams)
        .where(eq(my.teams.uid, input.teamId))
      await db
        .insert(my.teamMembers)
        .values({ teamId: team.id, memberId: BigInt(input.memberId), role: input.role })
        .onDuplicateKeyUpdate({ set: { role: input.role, lastSeenAt: 0 } })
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
  if (DATABASE_DIALECT === 'mysql')
    return withMysql(async db => {
      const [project] = await db
        .select({ id: my.projects.id })
        .from(my.projects)
        .where(eq(my.projects.uid, input.projectId))
      await db
        .insert(my.projectMembers)
        .values({ projectId: project.id, memberId: BigInt(input.memberId) })
        .onDuplicateKeyUpdate({ set: { memberId: sql`${my.projectMembers.memberId}` } })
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
  if (DATABASE_DIALECT === 'mysql')
    return withMysql(async db => {
      const [row] = await db
        .select()
        .from(my.apiKeys)
        .where(eq(my.apiKeys.id, BigInt(id)))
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
  if (DATABASE_DIALECT === 'mysql')
    return withMysql(async db =>
      affectedRows(
        await db
          .update(my.apiKeys)
          .set({ expiresAt })
          .where(eq(my.apiKeys.id, BigInt(id)))
      )
    )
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
  if (DATABASE_DIALECT === 'mysql')
    return withMysql(async db => Number(await new MysqlUserRepository(db).delete(id)))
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
  if (DATABASE_DIALECT === 'mysql')
    return withMysql(async db =>
      affectedRows(
        await db
          .update(my.users)
          .set(status)
          .where(eq(my.users.id, BigInt(id)))
      )
    )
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
