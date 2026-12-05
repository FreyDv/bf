// `pnpm db:schema` for this backend's persistence models: database/schema/<backend> (ADR-019 items 12, 13).
import { basename, resolve } from 'node:path';
import { schemaExport } from '@bf/migrate';

const project = resolve(import.meta.dirname, '..');
process.exitCode = schemaExport(
  { project, models: 'src/**/*.persistence-model.ts', name: basename(project) },
  process.argv.includes('--check'),
);
