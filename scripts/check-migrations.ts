// Migration check of CI (ADR-024, ADR-019 items 22, 23). It runs only when the pull request touches the
// migrations, a persistence model, drizzle.config.ts or database/schema, and it never needs a credential: the
// database is a throwaway container.
//
// 1. History: no `down` file (ADR-018), no migration of the base branch edited or deleted, every SQL file in the
//    journal and every journal entry a file, a `*.nTx.sql` file holds one statement of the allowed kinds (ADR-019
//    item 5), CONCURRENTLY nowhere else.
// 2. drizzle-kit (when the backend has drizzle.config.ts): `generate` creates no new file, `check` passes,
//    database/schema/<backend> equals `pnpm db:schema` (R24).
// 3. Database: a container set up like bfdb (ADR-018: one login doadmin, not a superuser, owning the backend's database;
//    the runner creates the schema app), the migration runner applies the migrations of the base branch, then those of the pull
//    request, then runs once more and must apply nothing.
//
// Each backend has its own database and its own history (malfbe: mal, cpbe: cp), so each is checked on its own, and
// one whose files the pull request does not touch is skipped.
//
//   node scripts/check-migrations.ts [--base <ref>] [--root <repo>]
//
// The base is the merge base of `--base` (default `$BASE_REF`, then `origin/main`) and HEAD, so the check sees what the
// pull request changes and nothing that landed on `main` after it branched.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
// The runner is the same file in both backends until it moves to a package; one of them runs every history.
import { migrate } from '../apps/malfbe/scripts/migrate.ts';

/** Each backend and the database it owns on bfdb (ADR-018). */
export const DATABASE_OF: Readonly<Record<string, string>> = { malfbe: 'mal', cpbe: 'cp' };

const JOURNAL = 'meta/_journal.json';
const NO_TRANSACTION_SUFFIX = '.nTx.sql';

export function contract(backend: string) {
  return {
    dir: `apps/${backend}/migrations`,
    backend: `apps/${backend}`,
    database: DATABASE_OF[backend] ?? backend,
    // What makes the check run: the migrations and everything drizzle-kit reads or writes.
    watched: new RegExp(
      `^(apps/${backend}/migrations/|apps/${backend}/drizzle\\.config\\.ts$|database/schema/${backend}/|apps/${backend}/src/.*\\.persistence-model\\.ts$)`,
    ),
  };
}
type Contract = ReturnType<typeof contract>;

/** Every file of the migrations directory, by its path inside it. */
export type Tree = Map<string, string>;

export type Plan = { errors: string[]; base: string[]; added: string[] };

const DOWN = /(^|[._-])down([._-]|$)/i;
const CONCURRENTLY = /\bconcurrently\b/i;
const NO_TRANSACTION_STATEMENT =
  /^(create\s+(unique\s+)?index\s+concurrently|drop\s+index\s+concurrently|reindex\s+(index|table)\s+concurrently|select\s+pg_create_logical_replication_slot\b)/i;

// The statements of a file, comments removed; enough for the statements these rules are about.
export function statements(sql: string): string[] {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
}

// A migration is a top-level SQL file; repeatable/ runs every time and meta/ is drizzle-kit's.
const isMigration = (name: string) => name.endsWith('.sql') && !name.includes('/');

function transactionErrors(name: string, sql: string): string[] {
  const parts = statements(sql);
  if (name.endsWith(NO_TRANSACTION_SUFFIX)) {
    return parts.length === 1 && NO_TRANSACTION_STATEMENT.test(parts[0] ?? '')
      ? []
      : [
          `${name}: a ${NO_TRANSACTION_SUFFIX} file holds exactly one CREATE INDEX CONCURRENTLY, DROP INDEX CONCURRENTLY, REINDEX ... CONCURRENTLY or pg_create_logical_replication_slot statement (ADR-019 item 18)`,
        ];
  }
  return parts.some((part) => CONCURRENTLY.test(part))
    ? [
        `${name}: CONCURRENTLY cannot run inside the transaction of a migration; put the statement alone in a file named *${NO_TRANSACTION_SUFFIX} (ADR-019 item 18)`,
      ]
    : [];
}

function journalErrors(head: Tree): string[] {
  const text = head.get(JOURNAL);
  const files = [...head.keys()].filter(isMigration);
  if (text === undefined) {
    return files.length === 0
      ? []
      : [`${JOURNAL} is missing; generate migrations with \`pnpm db:generate:<backend>\``];
  }
  const tags = ((JSON.parse(text) as { entries?: { tag: string }[] }).entries ?? []).map(
    (entry) => `${entry.tag}.sql`,
  );
  return [
    ...files.filter((name) => !tags.includes(name)).map((name) => `${name}: not in ${JOURNAL}`),
    ...tags.filter((name) => !head.has(name)).map((name) => `${name}: in ${JOURNAL} but missing`),
  ];
}

// What the pull request does to the history: no `down` file (ADR-019 item 1), no change to a migration that `main`
// already has, because every record in the history is a fact (ADR-018, Consequences), every added file fits the
// transaction its name implies (ADR-019 item 18), and the journal lists exactly the files.
export function plan(base: Tree, head: Tree): Plan {
  const errors: string[] = [];
  for (const name of head.keys()) {
    if (name.endsWith('.sql') && name.split('/').some((part) => DOWN.test(part)))
      errors.push(`${name}: down migrations are forbidden (ADR-018)`);
  }
  const baseMigrations = [...base.keys()].filter(isMigration);
  for (const name of baseMigrations) {
    if (!head.has(name)) errors.push(`${name}: a migration of the base branch was deleted`);
    else if (head.get(name) !== base.get(name))
      errors.push(`${name}: a migration of the base branch was edited`);
  }
  const added = [...head.keys()].filter((name) => isMigration(name) && !base.has(name)).sort();
  for (const name of added) errors.push(...transactionErrors(name, head.get(name) ?? ''));
  errors.push(...journalErrors(head));
  return { errors, base: baseMigrations.sort(), added };
}

function git(root: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function readTree(root: string, ref: string, dir: string): Tree {
  const files: Tree = new Map();
  const listing = git(root, ['ls-tree', '-r', '--name-only', ref, '--', dir]).split('\n');
  for (const path of listing.filter(Boolean)) {
    // `git show` keeps the content exactly as committed, line endings included.
    files.set(path.slice(dir.length + 1), git(root, ['show', `${ref}:${path}`]));
  }
  return files;
}

function writeTree(tree: Tree, into: string): string {
  for (const [name, content] of tree) {
    mkdirSync(dirname(join(into, name)), { recursive: true });
    writeFileSync(join(into, name), content);
  }
  return into;
}

const listFiles = (dir: string): string[] =>
  existsSync(dir) ? readdirSync(dir, { recursive: true, encoding: 'utf8' }).sort() : [];

// drizzle-kit reads the schema files and the migrations of the working tree (CI checks out HEAD). Paths are relative
// to the backend: drizzle-kit prefixes `./` to what it is given.
function drizzleErrors(root: string, target: Contract): string[] {
  const backend = join(root, target.backend);
  if (!existsSync(join(backend, 'drizzle.config.ts'))) return [];
  const errors: string[] = [];
  const kit = join(backend, 'node_modules/.bin/drizzle-kit');
  const out = mkdtempSync(join(tmpdir(), 'check-migrations-out-'));
  try {
    const source = join(root, target.dir);
    if (existsSync(source)) cpSync(source, out, { recursive: true });
    const before = listFiles(out);
    const schema = './src/**/*.persistence-model.ts';
    const generate = spawnSync(
      kit,
      ['generate', '--dialect', 'postgresql', '--schema', schema, '--out', relative(backend, out)],
      {
        cwd: backend,
        encoding: 'utf8',
      },
    );
    if (generate.status !== 0)
      errors.push(`drizzle-kit generate failed\n${generate.stdout}${generate.stderr}`);
    const created = listFiles(out).filter((name) => !before.includes(name));
    if (created.length > 0) {
      errors.push(
        `the schema has changes no migration holds (drizzle-kit generate created ${created.join(', ')}); run \`pnpm db:generate:<backend> --name=<name>\` and commit the result`,
      );
    }
    const check = spawnSync(
      kit,
      ['check', '--dialect', 'postgresql', '--out', relative(backend, join(root, target.dir))],
      {
        cwd: backend,
        encoding: 'utf8',
      },
    );
    if (check.status !== 0) errors.push(`drizzle-kit check failed\n${check.stdout}${check.stderr}`);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
  const schema = spawnSync(
    process.execPath,
    [join(backend, 'scripts/schema-export.ts'), '--check'],
    {
      encoding: 'utf8',
    },
  );
  if (schema.status !== 0) errors.push(`${schema.stdout}${schema.stderr}`.trim());
  return errors;
}

// The image of the clean database is the one `compose.yaml` runs locally (ADR-029): one home for the version.
function postgresImage(root: string): string {
  const match = /^\s+image:\s*(postgres:\S+)\s*$/m.exec(
    readFileSync(`${root}/compose.yaml`, 'utf8'),
  );
  if (!match?.[1]) throw new Error('compose.yaml has no postgres image');
  return match[1];
}

const PASSWORD = 'check';
// What bfdb provides: doadmin is not a superuser (docs/runbooks/bfdb-postgres.md) and owns the database of the backend
// (ADR-018); the schema app is left to the runner, as on a new database of bfdb (ADR-019 item 4).
const platformSql = (database: string) =>
  `CREATE ROLE doadmin LOGIN CREATEROLE CREATEDB REPLICATION BYPASSRLS PASSWORD '${PASSWORD}';
CREATE DATABASE ${database} OWNER doadmin;`;

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function docker(args: string[], input?: string) {
  return spawnSync('docker', args, { encoding: 'utf8', input });
}

function runAs(container: string, role: string, database: string, sql: string): void {
  const run = docker(
    [
      ...['exec', '-i', '-e', `PGPASSWORD=${PASSWORD}`, container, 'psql', '-X', '-q'],
      ...['-h', '127.0.0.1', '-U', role, '-d', database, '-v', 'ON_ERROR_STOP=1', '-f', '-'],
    ],
    sql,
  );
  if (run.status !== 0)
    throw new Error(`setup as ${role} in ${database} failed\n${run.stderr.trim()}`);
}

// The port the container publishes on the loopback: the runner connects to it from the host, like the Job does.
function publishedPort(container: string): number {
  const published = docker(['port', container, '5432/tcp']).stdout.trim().split('\n')[0] ?? '';
  const port = Number(published.slice(published.lastIndexOf(':') + 1));
  if (!(port > 0)) throw new Error(`no published port for ${container}`);
  return port;
}

export async function withDatabase<T>(
  image: string,
  database: string,
  use: (url: string) => Promise<T>,
): Promise<T> {
  if (!/^[a-z][a-z0-9_]*$/.test(database)) throw new Error(`not a database name: ${database}`);
  const container = `bf-migrations-${process.pid}`;
  // wal_level is the one of bfdb: the slot migration needs it.
  const started = docker([
    ...['run', '-d', '--rm', '--name', container, '-e', `POSTGRES_PASSWORD=${PASSWORD}`],
    ...['-p', '127.0.0.1::5432', image, '-c', 'wal_level=logical'],
  ]);
  if (started.status !== 0) throw new Error(`cannot start ${image}\n${started.stderr}`);
  try {
    // The image starts a temporary server on the socket only, restarts, and then listens on TCP: ready means TCP.
    for (let attempt = 0; ; attempt += 1) {
      const ready = docker(['exec', container, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']);
      if (ready.status === 0) break;
      if (attempt >= 60) throw new Error(`${image} did not become ready in 60 s`);
      await sleep(1000);
    }
    runAs(container, 'postgres', 'postgres', platformSql(database));
    const port = publishedPort(container);
    return await use(
      `postgres://doadmin:${PASSWORD}@127.0.0.1:${port}/${database}?sslmode=disable&options=-c%20search_path%3Dpublic`,
    );
  } finally {
    docker(['rm', '-f', container]);
  }
}

const reason = (error: unknown) => (error as Error).message.replace(/^migrate: /, '');

export async function check(root: string, baseRef: string): Promise<number> {
  let status = 0;
  for (const backend of Object.keys(DATABASE_OF)) {
    if ((await checkBackend(root, baseRef, contract(backend))) !== 0) status = 1;
  }
  return status;
}

async function checkBackend(root: string, baseRef: string, target: Contract): Promise<number> {
  const name = `check-migrations ${target.backend}`;
  const changed = git(root, ['diff', '--name-only', `${baseRef}...HEAD`])
    .split('\n')
    .filter((path) => target.watched.test(path));
  if (changed.length === 0) {
    console.log(`${name}: no change to the migrations or the schema, skipped`);
    return 0;
  }
  const mergeBase = git(root, ['merge-base', baseRef, 'HEAD']).trim();
  const base = readTree(root, mergeBase, target.dir);
  const head = readTree(root, 'HEAD', target.dir);
  const result = plan(base, head);
  const errors = [...result.errors, ...drizzleErrors(root, target)];
  if (errors.length > 0) {
    console.error(`${name}: ${errors.length} problem(s)\n${errors.join('\n')}`);
    return 1;
  }
  const scratch = mkdtempSync(join(tmpdir(), 'check-migrations-trees-'));
  try {
    const baseDir = writeTree(base, join(scratch, 'base'));
    const headDir = writeTree(head, join(scratch, 'head'));
    const failure = await withDatabase(postgresImage(root), target.database, async (url) => {
      for (const [stage, dir] of [
        ['base', baseDir],
        ['pull request', headDir],
      ] as const) {
        try {
          await migrate(url, dir);
        } catch (error) {
          return `${stage}: ${reason(error)}`;
        }
      }
      try {
        const again = await migrate(url, headDir);
        if (again.applied.length > 0) return `a second run applied ${again.applied.join(', ')}`;
      } catch (error) {
        return `second run: ${reason(error)}`;
      }
      return undefined;
    });
    if (failure) {
      console.error(`${name}: a migration failed on a clean database\n${failure}`);
      return 1;
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  console.log(
    `${name}: OK (${result.base.length} of the base branch, then ${result.added.length} of the pull request, a second run applied nothing)`,
  );
  return 0;
}

if (import.meta.main) {
  const argument = (flag: string) => {
    const at = process.argv.indexOf(flag);
    return at >= 0 ? process.argv[at + 1] : undefined;
  };
  const root = resolve(argument('--root') ?? `${import.meta.dirname}/..`);
  const base = argument('--base') ?? process.env['BASE_REF'] ?? 'origin/main';
  process.exit(await check(root, base));
}
