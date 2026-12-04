// drizzle-kit (ADR-019 items 9-11): the schema is TypeScript, the migrations are generated into ./migrations and
// applied by our own runner (scripts/migrate.ts), never by `drizzle-kit migrate` or `push`. No database connection:
// generate, check and export read the files only. The schemas migrations and debezium are SQL of custom migrations
// and stay outside the snapshot.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  // Every persistence model (STR-7, INF-5): the service tables of src/db/schema and each module's infrastructure.
  schema: './src/**/*.persistence-model.ts',
  out: './migrations',
  schemaFilter: ['app', 'public'],
});
