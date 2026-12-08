# Repositories

Use the abstract repository class as the Nest injection token. Methods accept business inputs and return promises of plain domain objects. The BrandKit module is the reference implementation.

1. Add a domain directory with `<entity>.repository.ts`, `mongo-<entity>.repository.ts`, `pg-<entity>.repository.ts` and a Nest module that exports the token. Import and export the domain module in RepositoryModule.
2. Inject the Mongoose model in the Mongo implementation. Map documents and virtuals to domain objects. In PG inject `PG_DB` as `PgDatabase`. Keep related writes (including join tables and submission answers) in one transaction.
3. Expose string IDs. Teams, projects and forms use their stable uid. Resolve these with `UidResolver.resolve('teams' | 'projects' | 'forms', uid)` inside PG repositories. Invalidate after a committed deletion. Select joined uids when projecting foreign keys. Other PG IDs are positive int8 decimal strings. Use `parsePgEntityId` before querying and return the operation's missing result for null. Mongo uses existing IDs, including BrandKit's legacy nanoid.
4. Convert write conflicts with `toDuplicateKeyError(error) ?? error`. Fields use domain camelCase. Inject only the repository in the service.
5. Add shared contract cases to `test/repository` and run `pnpm test:repository` from the server package. The PG test user needs permission to create a temporary database. Generate schema changes with `pnpm exec drizzle-kit generate` and include SQL and metadata together.

The startup module runs migrations before supplying the connection. Integration records retain created_at for the scheduled expiry of completed attempts. FK deletion order belongs to the domain repository.
