import { Inject, Injectable, NotFoundException } from '@nestjs/common'
import { eq, inArray, sql } from 'drizzle-orm'

import { MysqlUidResolver } from '../../database/mysql/uid-resolver'

import { toDuplicateKeyError } from '../../database/duplicate-key-error'
import { MYSQL_DB, MysqlDatabase } from '../../database/mysql'
import { brandKits, teams } from '../../database/mysql/schema'
import { BrandKitRepository, BrandKitSettings, NewBrandKit } from './brand-kit.repository'

@Injectable()
export class MysqlBrandKitRepository extends BrandKitRepository {
  constructor(
    @Inject(MYSQL_DB) private readonly db: MysqlDatabase,
    private readonly uids: MysqlUidResolver
  ) {
    super()
  }

  async findByTeamId(teamId: string) {
    const [kit] = await this.rows([teamId]).limit(1)
    return kit ?? null
  }

  async findAllInTeams(teamIds: string[]) {
    return teamIds.length ? await this.rows(teamIds) : []
  }

  private rows(teamIds: string[]) {
    return this.db
      .select({
        id: sql<string>`${brandKits.id}`.mapWith(String),
        teamId: teams.uid,
        logo: brandKits.logo,
        theme: brandKits.theme
      })
      .from(brandKits)
      .innerJoin(teams, eq(teams.id, brandKits.teamId))
      .where(inArray(teams.uid, teamIds))
  }

  async create({ teamId, logo, theme }: NewBrandKit) {
    const id = await this.uids.resolve('teams', teamId)
    if (id === null) throw new NotFoundException('Team not found')
    // Mongo minimizes empty embedded objects when creating a document.
    const initialTheme = theme && Object.keys(theme).length ? theme : null
    try {
      // MySQL has no RETURNING; MariaDB does, but both report the inserted ID.
      const [row] = await this.db
        .insert(brandKits)
        .values({ teamId: id, logo, theme: initialTheme })
        .$returningId()
      return row.id.toString()
    } catch (error) {
      throw toDuplicateKeyError(error) ?? error
    }
  }

  async update(teamId: string, { logo, theme }: BrandKitSettings) {
    if (logo === undefined && theme === undefined) return false
    const id = await this.uids.resolve('teams', teamId)
    if (id !== null) {
      // MySQL can't update a table through a LIMIT subquery on the same table.
      const [first] = await this.db
        .select({ id: brandKits.id })
        .from(brandKits)
        .where(eq(brandKits.teamId, id))
        .limit(1)
      if (first)
        await this.db.update(brandKits).set({ logo, theme }).where(eq(brandKits.id, first.id))
    }
    return true
  }
}
