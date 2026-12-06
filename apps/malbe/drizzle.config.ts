// drizzle-kit (ADR-019 items 9-11): the schema is TypeScript, the migrations are generated into ./migrations and
// applied by the runner of @bf/migrate after the platform migrations, never by `drizzle-kit migrate` or `push`. No
// database connection: generate, check and export read the files only. Only this backend's business tables: the
// platform tables (outbox, heartbeat) are @bf/migrate's.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  // Every persistence model of a business module (STR-7, INF-5), in its infrastructure/ (ADR-019 item 9).
  schema: './src/**/*.persistence-model.ts',
  out: './migrations',
  schemaFilter: ['app', 'public'],
});
