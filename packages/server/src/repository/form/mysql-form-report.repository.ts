import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { eq } from 'drizzle-orm'

import { MysqlUidResolver } from '../../database/mysql/uid-resolver'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { parsePgEntityId } from '../../database/entity-id'
import { MYSQL_DB, MysqlDatabase } from '../../database/mysql'
import { formReports } from '../../database/mysql/schema'
import { FormReport, FormReportRepository } from './form-report.repository'

@Injectable()
export class MysqlFormReportRepository extends FormReportRepository {
  constructor(
    @Inject(MYSQL_DB) private readonly db: MysqlDatabase,
    private readonly uids: MysqlUidResolver
  ) {
    super()
  }

  async findByForm(formId: string) {
    const id = await this.uids.resolve('forms', formId)
    if (id === null) return null
    const [row] = await this.db.select().from(formReports).where(eq(formReports.formId, id))
    return row
      ? { id: String(row.id), formId, responses: row.responses as FormReport['responses'] }
      : null
  }

  async create({ formId, responses }: Omit<FormReport, 'id'>) {
    const id = await this.uids.resolve('forms', formId)
    if (id === null) throw new NotFoundException()
    try {
      const [row] = await this.db
        .insert(formReports)
        .values({ formId: id, responses })
        .$returningId()
      return String(row.id)
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async update(id: string, responses: FormReport['responses']) {
    const key = parsePgEntityId(id)
    if (key !== null)
      await this.db.update(formReports).set({ responses }).where(eq(formReports.id, key))
    return true
  }
}
