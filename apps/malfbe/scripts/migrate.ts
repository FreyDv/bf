// The migration runner (ADR-019 items 14-17, 20, 21): `pnpm db:migrate:malfbe`, run by the migration Job as the one login doadmin
// (ADR-018). Node runs this file without a build step (erasable TypeScript only).
//
// 1. One session holds pg_advisory_lock for the whole run, so two Jobs never apply at once; the second waits.
// 2. migrations.history (name, sha256, applied_at) records every applied file. A file in the history with another
//    sha256 stops the run: an applied migration is a fact, never edited (ADR-018).
// 3. Files run in the order of meta/_journal.json. A plain file is one transaction (its statements split at drizzle's
//    `--> statement-breakpoint`, then the history row). A `*.nTx.sql` file holds exactly one statement and runs
//    without a transaction (ADR-019 item 18), then the history row.
// 4. Every file of repeatable/ runs after the migrations, each in one transaction, on every run; no hash is kept.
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

/** The migrations in journal order (none without a journal); throws when the journal names a missing file. */
export function readMigrations(dir: string): Migration[] {
  const path = join(dir, 'meta/_journal.json');
  if (!existsSync(path)) return [];
  const journal = JSON.parse(readFileSync(path, 'utf8')) as { entries?: JournalEntry[] };
  return (journal.entries ?? []).map(({ tag }) => {
    const name = `${tag}.sql`;
    const sql = readFileSync(join(dir, name), 'utf8');
    return { name, sql, sha256: sha256(sql), noTransaction: tag.endsWith(NO_TRANSACTION) };
  });
}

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

/** What to do with each file given the history; throws on an edited applied file or a bad `*.nTx.sql` file. */
export function plan(
  migrations: readonly Migration[],
  history: ReadonlyMap<string, string>,
): Step[] {
  const problems: string[] = [];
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
export async function run(client: pg.Client, dir: string, log: Log = () => {}): Promise<RunResult> {
  await client.query('SELECT pg_advisory_lock($1)', [LOCK_KEY]);
  try {
    for (const statement of SETUP_DDL) await client.query(statement);
    const { rows } = await client.query<{ name: string; sha256: string }>(
      'SELECT name, sha256 FROM migrations.history',
    );
    const steps = plan(readMigrations(dir), new Map(rows.map((row) => [row.name, row.sha256])));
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
    for (const file of readRepeatable(dir)) {
      try {
        await inTransaction(client, async () => {
          await client.query(file.sql);
        });
      } catch (error) {
        throw new Error(`migrate: repeatable/${file.name} failed: ${(error as Error).message}`, {
          cause: error,
        });
      }
      repeatable.push(file.name);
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

export const MIGRATIONS_DIR = resolve(import.meta.dirname, '../migrations');

/** Opens one connection, runs, closes it. */
export async function migrate(url: string, dir: string, log?: Log): Promise<RunResult> {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await run(client, dir, log);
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

if (import.meta.main) {
  try {
    await migrate(connectionString(process.env), process.argv[2] ?? MIGRATIONS_DIR, (line) =>
      console.log(jsonLine('info', line)),
    );
  } catch (error) {
    console.error(jsonLine('error', (error as Error).message));
    process.exitCode = 1;
  }
}
