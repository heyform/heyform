import { Inject, Injectable } from '@nestjs/common'
import { and, avg, between, eq, inArray, sql } from 'drizzle-orm'

import { UidResolver } from '../../database/uid-resolver'
import { date } from '@heyform-inc/utils'

import { PG_DB, PgDatabase } from '../../database/postgres'
import { formAnalytics, forms } from '../../database/schema'
import { FormAnalyticRepository } from './form-analytic.repository'
import { uidIn } from './pg-uid'

@Injectable()
export class PgFormAnalyticRepository extends FormAnalyticRepository {
  constructor(
    @Inject(PG_DB) private readonly db: PgDatabase,
    private readonly uids: UidResolver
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
    await this.db.execute(sql`
      insert into ${formAnalytics} (form_id, day, total_visits)
      select ${forms.id}, ${day}::date, 1 from ${forms} where ${uidIn(forms.uid, [formId])}
      on conflict (form_id, day) do update set total_visits = ${formAnalytics.totalVisits} + 1
    `)
  }

  async delete(formIds: string[]) {
    const ids = this.db.select({ id: forms.id }).from(forms).where(uidIn(forms.uid, formIds))
    const rows = await this.db
      .delete(formAnalytics)
      .where(inArray(formAnalytics.formId, ids))
      .returning({ id: formAnalytics.id })
    return rows.length > 0
  }
}
