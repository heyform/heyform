import { Inject, Injectable } from '@nestjs/common'
import { and, avg, between, eq, inArray, sql } from 'drizzle-orm'

import { UidResolver } from '../../database/uid-resolver'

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
      .where(and(eq(formAnalytics.formId, id), between(formAnalytics.createdAt, start, end)))
    return Number(row.value ?? 0)
  }

  async incrementVisits(formId: string, start: Date, end: Date) {
    await this.db.transaction(async tx => {
      const [form] = await tx
        .select({ id: forms.id })
        .from(forms)
        .where(uidIn(forms.uid, [formId]))
        .for('update')
      if (!form) return
      const [row] = await tx
        .select({ id: formAnalytics.id })
        .from(formAnalytics)
        .where(and(eq(formAnalytics.formId, form.id), between(formAnalytics.createdAt, start, end)))
        .limit(1)
      if (row)
        await tx
          .update(formAnalytics)
          .set({ totalVisits: sql`${formAnalytics.totalVisits}+1` })
          .where(eq(formAnalytics.id, row.id))
      else await tx.insert(formAnalytics).values({ formId: form.id, totalVisits: 1 })
    })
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
