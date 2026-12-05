// `pnpm db:schema [--check]` (ADR-019 items 12, 13, R24): database/schema/<name>/<model>.sql is `drizzle-kit export --sql`
// of each persistence model, headed by `-- pair: <the .ts file>`; the .ts file names the .sql back, and
// scripts/schema-pair.mjs checks the pair. One directory per owner of models: `platform` for those of this package,
// `<backend>` for a backend's. With --check nothing is written: a file that differs, is missing or has no model fails the
// run (the migration check calls it). Each owner's scripts/schema-export.ts calls schemaExport with its own project.
import { spawnSync } from 'node:child_process';
import { existsSync, globSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';

const SUFFIX = '.persistence-model.ts';

/** Who owns a set of persistence models. */
export interface SchemaProject {
  /** The directory drizzle-kit runs in, with drizzle-kit in its node_modules/.bin. */
  readonly project: string;
  /** The glob of the models relative to `project`: the `schema` of its drizzle.config.ts. */
  readonly models: string;
  /** The directory under database/schema. */
  readonly name: string;
}

/** Every persistence model, relative to the project, in name order. */
export function models(project: string, glob: string): string[] {
  return globSync(glob, { cwd: project }).sort();
}

export const sqlName = (model: string): string => `${basename(model, SUFFIX)}.sql`;

function exportSql(project: string, model: string): string {
  const drizzleKit = join(project, 'node_modules/.bin/drizzle-kit');
  const result = spawnSync(
    drizzleKit,
    ['export', '--sql', '--dialect', 'postgresql', '--schema', model],
    { cwd: project, encoding: 'utf8' },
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

/** The expected content of each file of database/schema/<name>; `root` is the repository. */
export function expected(target: SchemaProject, root: string): Map<string, string> {
  const files = new Map<string, string>();
  for (const model of models(target.project, target.models)) {
    const pair = relative(root, join(target.project, model));
    files.set(
      sqlName(model),
      `-- pair: ${pair}\n${idempotentSchemas(exportSql(target.project, model))}\n`,
    );
  }
  return files;
}

/** Writes database/schema/<name>, or with `check` only compares it; returns the exit code. */
export function schemaExport(target: SchemaProject, check: boolean): number {
  const root = resolve(target.project, '../..');
  const dir = join('database/schema', target.name);
  const at = join(root, dir);
  const files = expected(target, root);
  const present = existsSync(at) ? readdirSync(at).filter((n) => n.endsWith('.sql')) : [];
  const problems: string[] = [];
  for (const [name, content] of files) {
    const path = join(at, name);
    const current = existsSync(path) ? readFileSync(path, 'utf8') : undefined;
    if (current === content) continue;
    if (check) problems.push(`${dir}/${name} ${current === undefined ? 'is missing' : 'differs'}`);
    else {
      mkdirSync(at, { recursive: true });
      writeFileSync(path, content);
      console.log(`db:schema: wrote ${dir}/${name}`);
    }
  }
  for (const name of present.filter((n) => !files.has(n))) {
    problems.push(`${dir}/${name} has no persistence model; delete it`);
  }
  if (problems.length > 0) {
    console.error(
      `db:schema: ${problems.length} problem(s); run \`pnpm db:schema\`\n${problems.join('\n')}`,
    );
    return 1;
  }
  if (check) console.log(`db:schema: OK (${files.size} file(s) of ${dir} equal the export)`);
  return 0;
}
