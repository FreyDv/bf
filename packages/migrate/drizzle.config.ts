// drizzle-kit for the platform tables (ADR-019 items 9-11): the models are TypeScript, the migrations are generated into
// ./migrations and applied by the runner of this package before each backend's own, never by `drizzle-kit migrate` or
// `push`. No database connection: generate, check and export read the files only. The schemas migrations and debezium
// are SQL of custom migrations and stay outside the snapshot.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'postgresql',
  schema: './models/*.persistence-model.ts',
  out: './migrations',
  schemaFilter: ['app', 'public'],
});
