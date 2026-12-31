import { defineConfig } from 'drizzle-kit'

// MySQL 8.4+ and MariaDB 11.4+. Generate with `pnpm exec drizzle-kit generate --config drizzle.mysql.config.ts`.
export default defineConfig({
  dialect: 'mysql',
  schema: './src/database/mysql/schema.ts',
  out: './drizzle-mysql'
})
