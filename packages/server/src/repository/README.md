# Repositories

Use the abstract repository class as the Nest injection token. Methods accept business inputs and return promises of plain domain objects. The BrandKit module is the reference implementation.

1. Add a domain directory with `<entity>.repository.ts`, `mongo-<entity>.repository.ts`, `pg-<entity>.repository.ts`, `mysql-<entity>.repository.ts` and a Nest module that exports the token. Choose the class with `byDialect`. Import and export the domain module in RepositoryModule.
2. Inject the Mongoose model in the Mongo implementation. Map documents and virtuals to domain objects. In PG inject `PG_DB` as `PgDatabase`. Keep related writes (including join tables and submission answers) in one transaction.
3. Expose string IDs. Teams, projects and forms use their stable uid. Resolve these with `UidResolver.resolve('teams' | 'projects' | 'forms', uid)` inside PG repositories. Invalidate after a committed deletion. Select joined uids when projecting foreign keys. Other PG IDs are positive int8 decimal strings. Use `parsePgEntityId` before querying and return the operation's missing result for null. Mongo uses existing IDs, including BrandKit's legacy nanoid.
4. Convert write conflicts with `toDuplicateKeyError(error) ?? error`. Fields use domain camelCase. Inject only the repository in the service.
5. Add shared contract cases to `test/repository` and run `pnpm test:repository` from the server package. The PG and MySQL test users need permission to create a temporary database. Run MySQL cases on MySQL and MariaDB with `withMysql` from `test/repository/mysql.ts`. Generate schema changes with `pnpm exec drizzle-kit generate`, or `pnpm exec drizzle-kit generate --config drizzle.mysql.config.ts` for MySQL, and include SQL and metadata together. Change both schemas together.

## MySQL and MariaDB

The `mysql` dialect supports MySQL 8.4+ and MariaDB 11.4+, checked at startup. Inject `MYSQL_DB` as `MysqlDatabase` and `MysqlUidResolver`, and import tables from `database/mysql/schema`.

- There is no `RETURNING` in MySQL. Use `$returningId()` for inserted IDs and select anything else. Multi-row `$returningId()` relies on consecutive auto-increment IDs, so prefer one row per insert when the IDs matter.
- MariaDB has no `->`/`->>`. Use `json_extract`, `json_unquote(json_extract(...))` or `json_value`. `json_type` returns `INTEGER`, `DOUBLE`, `STRING`, `BOOLEAN`, `NULL`, `ARRAY` or `OBJECT` on both, and MySQL also returns `UNSIGNED INTEGER` for integers of 2^32 and above. Compare JSON documents with `jsonEquals(db, column, value)`.
- MySQL reorders JSON object keys like jsonb. MariaDB keeps them, so don't rely on key order either way.
- Use `insert().onDuplicateKeyUpdate()` for upserts. It runs on any unique key, not a chosen target. Use `x <=> y` for `IS NOT DISTINCT FROM` and `x is null, x desc` for `NULLS LAST`.
- An UPDATE or DELETE can't read the same table in a subquery, and `IN` subqueries can't use `LIMIT`. Select the IDs first.
- The database collation is `utf8mb4_bin`, so comparisons are case-sensitive as in PostgreSQL. Unlike PostgreSQL it ignores trailing spaces, so `'a'` equals `'a '`. Sessions use UTC and READ COMMITTED.
- Size VARCHAR columns for the longest value the app writes: strict mode rejects longer values where PostgreSQL `text` accepts them.

The first migration runs `ALTER DATABASE`, so the database user needs the ALTER privilege on the database. MySQL commits each DDL statement, so a migration that fails partway leaves its earlier statements applied and unrecorded. Restore a backup or drop the partial objects before restarting. Keep new migrations small. The migration lock (`GET_LOCK`) serializes replicas on one primary. Multi-primary clusters such as Galera aren't supported.

The startup module runs migrations before supplying the connection. Integration records retain created_at for the scheduled expiry of completed attempts. FK deletion order belongs to the domain repository.
