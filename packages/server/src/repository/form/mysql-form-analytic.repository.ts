import { Inject, Injectable } from '@nestjs/common'
import { and, avg, between, eq, inArray, sql } from 'drizzle-orm'

import { MysqlUidResolver } from '../../database/mysql/uid-resolver'
import { date } from '@heyform-inc/utils'

import { MYSQL_DB, MysqlDatabase } from '../../database/mysql'
import { formAnalytics, forms } from '../../database/mysql/schema'
import { FormAnalyticRepository } from './form-analytic.repository'
import { uidIn } from './mysql-uid'

@Injectable()
export class MysqlFormAnalyticRepository extends FormAnalyticRepository {
  constructor(
    @Inject(MYSQL_DB) private readonly db: MysqlDatabase,
    private readonly uids: MysqlUidResolver
  ) {
    super()
  }

  async averageVisits(formId: string, start: Date, end: Date) {
    const id = await this.uids.resolve('forms', formId)
    if (id === null) return 0
    const [row] = await this.db
      .select({ value: avg(formAnalytics.totalVisits) })
      .from(formAnalytics)
      .where(
        and(
          eq(formAnalytics.formId, id),
          between(
            formAnalytics.day,
            date(start).format('YYYY-MM-DD'),
            date(end).format('YYYY-MM-DD')
          ),
          between(formAnalytics.createdAt, start, end)
        )
      )
    return Number(row.value ?? 0)
  }

  async incrementVisits(formId: string, start: Date) {
    const day = date(start).format('YYYY-MM-DD')
    // Resolve the form in the upsert so a concurrent purge can't leave a stale foreign key.
    await this.db
      .insert(formAnalytics)
      .select(qb =>
        qb
          .select({
            id: sql`null`.as('id'),
            formId: forms.id,
            day: sql`${day}`.as('day'),
            totalVisits: sql`1`.as('total_visits'),
            createdAt: sql`current_timestamp(3)`.as('created_at'),
            updatedAt: sql`current_timestamp(3)`.as('updated_at')
          })
          .from(forms)
          .where(uidIn(forms.uid, [formId]))
      )
      .onDuplicateKeyUpdate({
        set: {
          totalVisits: sql`${formAnalytics.totalVisits} + 1`,
          // As in the PostgreSQL upsert, only the counter changes on a repeat visit.
          updatedAt: sql`${formAnalytics.updatedAt}`
        }
      })
  }

  async delete(formIds: string[]) {
    const ids = this.db.select({ id: forms.id }).from(forms).where(uidIn(forms.uid, formIds))
    const [result] = await this.db.delete(formAnalytics).where(inArray(formAnalytics.formId, ids))
    return result.affectedRows > 0
  }
}
