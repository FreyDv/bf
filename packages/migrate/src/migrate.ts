// The migration runner (ADR-019 items 14-17, 20, 21): what each backend's migration Job runs (its scripts/migrate.ts calls
// main with its own migrations directory; `pnpm db:migrate:<backend>` locally), as the one login doadmin (ADR-018).
// Plain Node, no framework: erasable TypeScript that the scripts and tests of the repository run as it is; dist/ exists
// only because Node strips no types under node_modules, which is where the image holds this package.
//
// 1. One session holds pg_advisory_lock for the whole run, so two Jobs never apply at once; the second waits.
// 2. migrations.history (name, sha256, applied_at) records every applied file. A file in the history with another
//    sha256 stops the run: an applied migration is a fact, never edited (ADR-018). So does a row that no file has: an
//    applied migration is never deleted or renamed either. Both stop the run before it applies anything.
// 3. Two histories share that table. First the platform migrations of this package (migrations/: the outbox, the
//    heartbeat, Debezium's offsets and slot, which every backend's database needs), recorded as `platform/<file>`;
//    then the backend's own, recorded under the bare file name. Each runs in the order of its meta/_journal.json. A
//    plain file is one transaction (its statements split at drizzle's `--> statement-breakpoint`, then the history
//    row). A `*.nTx.sql` file holds exactly one statement and runs without a transaction (ADR-019 item 18), then the
//    history row.
// 4. Every file of repeatable/ runs after the migrations, the platform's before the backend's, each in one transaction,
//    on every run; no hash is kept.
// 5. Before anything else it creates the schemas app and migrations if they are missing (ADR-019 item 4).
//
// The session's search_path is public: drizzle-kit qualifies every table outside public, so an unqualified name in a
// migration means public, whatever DB_SCHEMA the application uses.
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import pg from 'pg';
import { buildConnectionUrl, readDbConfig } from '@bf/db-utils';

export const BREAKPOINT = '--> statement-breakpoint';
export const NO_TRANSACTION = '.nTx';
// Any constant shared by every runner; the value only has to stay the same.
export const LOCK_KEY = 7_340_092;
// How the history names a platform migration, so that a backend's file of the same name never collides with it.
export const PLATFORM_PREFIX = 'platform/';
/** The platform migrations of this package; the same path from src/ and from dist/. */
export const PLATFORM_MIGRATIONS_DIR = resolve(import.meta.dirname, '../migrations');

export interface JournalEntry {
  readonly tag: string;
}

export interface Migration {
  readonly name: string;
  readonly sql: string;
  readonly sha256: string;
  readonly noTransaction: boolean;
}

export interface Log {
  (line: string): void;
}

export const sha256 = (text: string): string => createHash('sha256').update(text).digest('hex');

/**
 * The migrations in journal order (none without a journal), named as the history records them: `prefix` and the file
 * name. Throws when the journal names a missing file.
 */
export function readMigrations(dir: string, prefix = ''): Migration[] {
  const path = join(dir, 'meta/_journal.json');
  if (!existsSync(path)) return [];
  const journal = JSON.parse(readFileSync(path, 'utf8')) as { entries?: JournalEntry[] };
  return (journal.entries ?? []).map(({ tag }) => {
    const sql = readFileSync(join(dir, `${tag}.sql`), 'utf8');
    return {
      name: `${prefix}${tag}.sql`,
      sql,
      sha256: sha256(sql),
      noTransaction: tag.endsWith(NO_TRANSACTION),
    };
  });
}

/** Where the runner reads: the platform migrations and the backend's own directory. */
export interface Sources {
  readonly platform: string;
  readonly app: string;
}

/** Every migration in the order it is applied: the platform's, then the backend's. */
export const readAll = (sources: Sources): Migration[] => [
  ...readMigrations(sources.platform, PLATFORM_PREFIX),
  ...readMigrations(sources.app),
];

/** The repeatable files, in name order. */
export function readRepeatable(dir: string): { name: string; sql: string }[] {
  const at = join(dir, 'repeatable');
  let names: string[];
  try {
    names = readdirSync(at).filter((name) => name.endsWith('.sql'));
  } catch {
    return [];
  }
  return names.sort().map((name) => ({ name, sql: readFileSync(join(at, name), 'utf8') }));
}

/** The statements of a plain file: drizzle separates them with a breakpoint line. */
export function splitStatements(sql: string): string[] {
  return sql
    .split(BREAKPOINT)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** The statements of a `*.nTx.sql` file, comments removed; it may hold exactly one. */
export function nonTransactionStatements(sql: string): string[] {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
}

export type Step =
  | { readonly kind: 'skip'; readonly migration: Migration }
  | { readonly kind: 'apply'; readonly migration: Migration };

/**
 * What to do with each file given the history; throws on an edited applied file, on a history row that still has the
 * bare name of a platform file, or on a bad `*.nTx.sql` file.
 */
export function plan(
  migrations: readonly Migration[],
  history: ReadonlyMap<string, string>,
): Step[] {
  const problems: string[] = [];
  const names = new Set(migrations.map((migration) => migration.name));
  // Only the bare name of a platform file refuses the run: that database has not had the one-time rename of its
  // history (docs/runbooks/bfdb-postgres.md), and applying would create the platform tables again. Any other row with
  // no file is a newer image's migration after a rollback (ADR-026 item 18) and is left alone.
  for (const name of history.keys()) {
    if (!names.has(name) && names.has(PLATFORM_PREFIX + name)) {
      problems.push(
        `${name}: applied under its bare name, the platform file is now ${PLATFORM_PREFIX}${name}; rename the history row first (docs/runbooks/bfdb-postgres.md)`,
      );
    }
  }
  const steps = migrations.map((migration): Step => {
    const applied = history.get(migration.name);
    if (applied !== undefined) {
      if (applied !== migration.sha256) {
        problems.push(
          `${migration.name}: applied with sha256 ${applied}, the file now has ${migration.sha256}`,
        );
      }
      return { kind: 'skip', migration };
    }
    if (migration.noTransaction && nonTransactionStatements(migration.sql).length !== 1) {
      problems.push(
        `${migration.name}: a ${NO_TRANSACTION}.sql file holds exactly one statement (ADR-019 item 18)`,
      );
    }
    return { kind: 'apply', migration };
  });
  if (problems.length > 0) throw new Error(`migrate: refused\n${problems.join('\n')}`);
  return steps;
}

// The schema app holds the tables of the app (ADR-019 item 4): the runner creates it, so a new database needs nothing
// by hand; drizzle-kit writes CREATE SCHEMA without IF NOT EXISTS, so the first migration does not.
const SETUP_DDL = [
  'CREATE SCHEMA IF NOT EXISTS app',
  'CREATE SCHEMA IF NOT EXISTS migrations',
  `CREATE TABLE IF NOT EXISTS migrations.history (
    name text PRIMARY KEY,
    sha256 text NOT NULL,
    applied_at timestamptz NOT NULL DEFAULT now()
  )`,
];

async function inTransaction(client: pg.Client, work: () => Promise<void>): Promise<void> {
  await client.query('BEGIN');
  try {
    await work();
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  }
}

export interface RunResult {
  readonly applied: string[];
  readonly skipped: number;
  readonly repeatable: string[];
}

/** Applies what is missing on an open connection; the caller owns the connection. */
export async function run(
  client: pg.Client,
  sources: Sources,
  log: Log = () => {},
): Promise<RunResult> {
  await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
  try {
    for (const statement of SETUP_DDL) await client.query(statement);
    const { rows } = await client.query<{ name: string; sha256: string }>(
      'SELECT name, sha256 FROM migrations.history',
    );
    const steps = plan(readAll(sources), new Map(rows.map((row) => [row.name, row.sha256])));
    const applied: string[] = [];
    const record = (migration: Migration) =>
      client.query('INSERT INTO migrations.history (name, sha256) VALUES ($1, $2)', [
        migration.name,
        migration.sha256,
      ]);
    for (const step of steps) {
      if (step.kind === 'skip') continue;
      const { migration } = step;
      try {
        if (migration.noTransaction) {
          await client.query(migration.sql);
          await record(migration);
        } else {
          await inTransaction(client, async () => {
            for (const statement of splitStatements(migration.sql)) await client.query(statement);
            await record(migration);
          });
        }
      } catch (error) {
        throw new Error(`migrate: ${migration.name} failed: ${(error as Error).message}`, {
          cause: error,
        });
      }
      applied.push(migration.name);
      log(`migrate: applied ${migration.name}`);
    }
    const repeatable: string[] = [];
    const files = [
      ...readRepeatable(sources.platform).map((file) => ({ ...file, prefix: PLATFORM_PREFIX })),
      ...readRepeatable(sources.app).map((file) => ({ ...file, prefix: '' })),
    ];
    for (const file of files) {
      const name = `${file.prefix}repeatable/${file.name}`;
      try {
        await inTransaction(client, async () => {
          await client.query(file.sql);
        });
      } catch (error) {
        throw new Error(`migrate: ${name} failed: ${(error as Error).message}`, { cause: error });
      }
      repeatable.push(name);
    }
    const skipped = steps.length - applied.length;
    log(
      `migrate: OK (${applied.length} applied, ${skipped} already applied, ${repeatable.length} repeatable)`,
    );
    return { applied, skipped, repeatable };
  } finally {
    // On a broken connection the unlock fails too; the session's end releases the lock, and the first error is kept.
    await client.query('SELECT pg_advisory_unlock($1)', [LOCK_KEY]).catch(() => {});
  }
}

/** The connection of the runner: the DB_* settings (ADR-018) with the search_path public. */
export function connectionString(env: NodeJS.ProcessEnv): string {
  const config = readDbConfig(env);
  return buildConnectionUrl({ ...config, schema: 'public' });
}

/**
 * Opens one connection, applies the platform migrations and then those of the backend's directory `app`, closes it.
 * `platform` is replaced only by the migration check and the tests.
 */
export async function migrate(
  url: string,
  app: string,
  options: { readonly log?: Log; readonly platform?: string } = {},
): Promise<RunResult> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await run(
      client,
      { platform: options.platform ?? PLATFORM_MIGRATIONS_DIR, app },
      options.log,
    );
  } finally {
    await client.end().catch(() => {});
  }
}

/** One JSON line in the shape of the backend's pino output, so the Job's log is read like the app's (ADR-016 item 1). */
export const jsonLine = (level: 'info' | 'error', msg: string, now = new Date()): string =>
  JSON.stringify({
    level: level === 'info' ? 30 : 50,
    time: now.getTime(),
    context: 'migrate',
    msg,
  });

/** The command of a backend's migration Job: the DB_* settings, JSON lines, exit code 1 on any failure. */
export async function main(app: string, env: NodeJS.ProcessEnv = process.env): Promise<void> {
  try {
    await migrate(connectionString(env), app, {
      log: (line) => console.log(jsonLine('info', line)),
    });
  } catch (error) {
    console.error(jsonLine('error', (error as Error).message));
    process.exitCode = 1;
  }
}
