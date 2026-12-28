import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { and, eq, gt, inArray, lte, sql } from 'drizzle-orm'

import { MysqlUidResolver } from '../../database/mysql/uid-resolver'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { parsePgEntityId } from '../../database/entity-id'
import { MYSQL_DB, MysqlDatabase } from '../../database/mysql'
import { forms, submissionIpLimits as limits } from '../../database/mysql/schema'
import { IpLimit, NewIpLimit, SubmissionIpLimitRepository } from './submission-ip-limit.repository'

const limitColumns = { id: limits.id, count: limits.count, expiredAt: limits.expiredAt }

@Injectable()
export class MysqlSubmissionIpLimitRepository extends SubmissionIpLimitRepository {
  constructor(
    @Inject(MYSQL_DB) private readonly db: MysqlDatabase,
    private readonly uids: MysqlUidResolver
  ) {
    super()
  }
  async find(formId: string, ip: string) {
    const [row] = await this.db
      .select(limitColumns)
      .from(limits)
      .innerJoin(forms, eq(forms.id, limits.formId))
      .where(and(eq(forms.uid, formId), eq(limits.ip, ip)))
    return row ? { ...row, id: String(row.id), formId, ip } : null
  }
  async rekey(formId: string, previousIp: string, ip: string) {
    const key = await this.uids.resolve('forms', formId)
    if (!key) return null
    try {
      return await this.db.transaction(async tx => {
        const [row] = await tx
          .select(limitColumns)
          .from(limits)
          .where(and(eq(limits.formId, key), eq(limits.ip, previousIp)))
          .for('update')
        if (!row) return null
        await tx.update(limits).set({ ip }).where(eq(limits.id, row.id))
        return { ...row, id: String(row.id), formId, ip }
      })
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async update({ id, count, expiredAt }: IpLimit, values: Pick<NewIpLimit, 'count' | 'expiredAt'>) {
    const key = parsePgEntityId(id)
    if (!key) return false
    const [result] = await this.db
      .update(limits)
      .set(values)
      .where(and(eq(limits.id, key), eq(limits.count, count), eq(limits.expiredAt, expiredAt)))
    return result.affectedRows > 0
  }
  async release(formId: string, ip: string) {
    const key = await this.uids.resolve('forms', formId)
    if (key)
      await this.db
        .update(limits)
        .set({ count: sql`${limits.count}-1` })
        .where(and(eq(limits.formId, key), eq(limits.ip, ip), gt(limits.count, 0)))
  }
  async expired(now: number) {
    return this.db
      .select({
        id: sql<string>`${limits.id}`.mapWith(String),
        formId: forms.uid,
        ip: limits.ip,
        count: limits.count,
        expiredAt: limits.expiredAt
      })
      .from(limits)
      .innerJoin(forms, eq(forms.id, limits.formId))
      .where(and(gt(limits.expiredAt, 0), lte(limits.expiredAt, now)))
  }
  async create(data: NewIpLimit) {
    const formId = await this.uids.resolve('forms', data.formId)
    if (!formId) throw new NotFoundException('Form not found')
    try {
      const [row] = await this.db
        .insert(limits)
        .values({ ...data, formId })
        .$returningId()
      return String(row.id)
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }
  async deleteByIds(ids: string[]) {
    const keys = ids.map(parsePgEntityId).filter((id): id is bigint => id !== null)
    const [result] = await this.db.delete(limits).where(inArray(limits.id, keys))
    return result.affectedRows > 0
  }
  async deleteInForms(formIds: string[]) {
    const keys = this.db.select({ id: forms.id }).from(forms).where(inArray(forms.uid, formIds))
    const [result] = await this.db.delete(limits).where(inArray(limits.formId, keys))
    return result.affectedRows > 0
  }
}
