// `pnpm db:schema [--check]` (ADR-019 items 12, 13, R24): database/schema/<backend>/<name>.sql is `drizzle-kit export --sql` of each
// persistence model, headed by `-- pair: <the .ts file>`; the .ts file names the .sql back, and
// scripts/schema-pair.mjs checks the pair. With --check nothing is written: a file that differs, is missing or has no
// model fails the run (the migration check calls it).
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';

const BACKEND = resolve(import.meta.dirname, '..');
const ROOT = resolve(BACKEND, '../..');
// One directory per backend: each owns its own database (mal for malfbe, cp for cpbe).
const APP = basename(BACKEND);
const TARGET = join(ROOT, 'database/schema', APP);
const SUFFIX = '.persistence-model.ts';

/** Every persistence model, relative to the backend, in name order (the glob of drizzle.config.ts). */
export function models(backend = BACKEND): string[] {
  return globSync(`src/**/*${SUFFIX}`, { cwd: backend }).sort();
}

export const sqlName = (model: string): string => `${basename(model, SUFFIX)}.sql`;

function exportSql(backend: string, model: string): string {
  const drizzleKit = join(backend, 'node_modules/.bin/drizzle-kit');
  const result = spawnSync(
    drizzleKit,
    ['export', '--sql', '--dialect', 'postgresql', '--schema', model],
    { cwd: backend, encoding: 'utf8' },
  );
  if (result.status !== 0) {
    throw new Error(`drizzle-kit export failed for ${model}\n${result.stderr}`);
  }
  return result.stdout.trim();
}

/**
 * drizzle-kit writes `CREATE SCHEMA "app";`, but a restore from zero runs these files on a database where the
 * schema already exists (ADR-019 item 13), so the statement is made idempotent.
 */
export const idempotentSchemas = (sql: string): string =>
  sql.replace(/^CREATE SCHEMA ("[^"]+");$/gm, 'CREATE SCHEMA IF NOT EXISTS $1;');

/** The expected content of each file of database/schema/<backend>. */
export function expected(backend = BACKEND, root = ROOT): Map<string, string> {
  const files = new Map<string, string>();
  for (const model of models(backend)) {
    const pair = relative(root, join(backend, model));
    files.set(
      sqlName(model),
      `-- pair: ${pair}\n${idempotentSchemas(exportSql(backend, model))}\n`,
    );
  }
  return files;
}

if (import.meta.main) {
  const check = process.argv.includes('--check');
  const files = expected();
  const present = existsSync(TARGET) ? readdirSync(TARGET).filter((n) => n.endsWith('.sql')) : [];
  const problems: string[] = [];
  for (const [name, content] of files) {
    const path = join(TARGET, name);
    const current = existsSync(path) ? readFileSync(path, 'utf8') : undefined;
    if (current === content) continue;
    if (check)
      problems.push(
        `database/schema/${APP}/${name} ${current === undefined ? 'is missing' : 'differs'}`,
      );
    else {
      mkdirSync(TARGET, { recursive: true });
      writeFileSync(path, content);
      console.log(`db:schema: wrote database/schema/${APP}/${name}`);
    }
  }
  for (const name of present.filter((n) => !files.has(n))) {
    problems.push(`database/schema/${APP}/${name} has no persistence model; delete it`);
  }
  if (problems.length > 0) {
    console.error(
      `db:schema: ${problems.length} problem(s); run \`pnpm db:schema\`\n${problems.join('\n')}`,
    );
    process.exitCode = 1;
  } else if (check) {
    console.log(`db:schema: OK (${files.size} file(s) equal the export)`);
  }
}
