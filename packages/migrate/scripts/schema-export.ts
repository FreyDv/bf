// `pnpm db:schema` for the platform models of this package: database/schema/platform (ADR-019 items 12, 13).
import { resolve } from 'node:path';
import { schemaExport } from '../src/schema-export.ts';

process.exitCode = schemaExport(
  {
    project: resolve(import.meta.dirname, '..'),
    models: 'models/*.persistence-model.ts',
    name: 'platform',
  },
  process.argv.includes('--check'),
);
