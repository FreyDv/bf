// Migration check of CI (ADR-018, ADR-036): applies the migrations of the base branch and then those of the
// pull request to a clean Postgres, and fails on any error. It runs only when the pull request touches the
// migrations directory, and it never needs a credential: the database is a throwaway container.
//
// The container is set up like bfdb (ADR-091 item 5, ADR-094): doadmin and the roles migrator, app and monitor as the
// platform creates them, the database bf owned by doadmin, then the bootstrap of database/bootstrap run as doadmin, the
// same `apps/backend/scripts/db/bootstrap.ts` the Job runs. The migrations then run as bf_migrator acting as bf (SET ROLE
// through the start parameter `role`, the search_path app as ADR-061 sets it): a migration that needs more than that
// fails here, not on the cluster. Moving this check to the journal and the runner of ADR-092 is CDC-1 PR2.
//
//   node scripts/check-migrations.ts [--base <ref>] [--root <repo>]
//
// The base is the merge base of `--base` (default `$BASE_REF`, then `origin/main`) and HEAD, so the check sees what the
// pull request changes and nothing that landed on `main` after it branched.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Where the migrations live and how one is applied: the only place that says so (ADR-036, ADR-075). The files are
// forward-only SQL (ADR-013) run in name order; one file is one transaction, `psql` reads it from stdin. A file named
// `*.no-transaction.sql` runs without the transaction: it holds exactly one statement that Postgres refuses inside a
// transaction block (`CREATE INDEX CONCURRENTLY` and its kin, ADR-075).
export const CONTRACT = {
  dir: 'apps/backend/migrations',
  noTransactionSuffix: '.no-transaction.sql',
  apply: [
    'psql',
    '-X',
    '-q',
    '-h',
    '127.0.0.1',
    '-U',
    'bf_migrator',
    '-d',
    'bf',
    '-v',
    'ON_ERROR_STOP=1',
    '--single-transaction',
    '-f',
    '-',
  ],
};

/** The `psql` command for one file: without `--single-transaction` for a `*.no-transaction.sql` file. */
export function applyCommand(name: string): string[] {
  return name.endsWith(CONTRACT.noTransactionSuffix)
    ? CONTRACT.apply.filter((part) => part !== '--single-transaction')
    : CONTRACT.apply;
}

// The settings every session of the apply command starts with (libpq reads PGOPTIONS): bf_migrator acts as bf, the owner
// of the objects, and unqualified names land in app (ADR-091 item 1, ADR-094 item 12).
export const APPLY_OPTIONS = '-c role=bf -c search_path=app';

export type Migrations = Map<string, string>;

export type Plan = { errors: string[]; applyFirst: string[]; applyThen: string[] };

const DOWN = /(^|[._-])down([._-]|$)/i;
const CONCURRENTLY = /\bconcurrently\b/i;
const NO_TRANSACTION_STATEMENT =
  /^(create\s+(unique\s+)?index\s+concurrently|drop\s+index\s+concurrently|reindex\s+(index|table)\s+concurrently)\b/i;

// The statements of a file, comments removed; enough for the index statements this rule is about.
export function statements(sql: string): string[] {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .split(';')
    .map((part) => part.trim())
    .filter(Boolean);
}

// ADR-075: what a file may hold, by its name.
function transactionErrors(name: string, sql: string): string[] {
  const parts = statements(sql);
  if (name.endsWith(CONTRACT.noTransactionSuffix)) {
    return parts.length === 1 && NO_TRANSACTION_STATEMENT.test(parts[0] ?? '')
      ? []
      : [
          `${name}: a ${CONTRACT.noTransactionSuffix} file holds exactly one CREATE INDEX CONCURRENTLY, DROP INDEX CONCURRENTLY or REINDEX ... CONCURRENTLY statement (ADR-075)`,
        ];
  }
  return parts.some((part) => CONCURRENTLY.test(part))
    ? [
        `${name}: CONCURRENTLY cannot run inside the transaction of a migration; put the statement alone in a file named *${CONTRACT.noTransactionSuffix} (ADR-075)`,
      ]
    : [];
}

// What the pull request does to the history: no `down` file (ADR-013 item 4), no change to a migration that `main`
// already has, because every record in the history is a fact (ADR-013, Consequences), and every added file fits the
// transaction its name implies (ADR-075).
export function plan(base: Migrations, head: Migrations): Plan {
  const errors: string[] = [];
  for (const name of head.keys()) {
    if (name.split('/').some((part) => DOWN.test(part)))
      errors.push(`${name}: down migrations are forbidden (ADR-013)`);
  }
  for (const [name, sql] of base) {
    if (!head.has(name)) errors.push(`${name}: a migration of the base branch was deleted`);
    else if (head.get(name) !== sql)
      errors.push(`${name}: a migration of the base branch was edited`);
  }
  const added = [...head.keys()].filter((name) => !base.has(name)).sort();
  for (const name of added) errors.push(...transactionErrors(name, head.get(name) ?? ''));
  return { errors, applyFirst: [...base.keys()].sort(), applyThen: added };
}

const sqlFile = (name: string) => name.endsWith('.sql');

function git(root: string, args: string[]): string {
  return execFileSync('git', args, {
    cwd: root,
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  });
}

function readTree(root: string, ref: string): Migrations {
  const files = new Map<string, string>();
  const listing = git(root, ['ls-tree', '-r', '--name-only', ref, '--', CONTRACT.dir]).split('\n');
  for (const path of listing.filter(Boolean)) {
    const name = path.slice(CONTRACT.dir.length + 1);
    // `git show` keeps the content exactly as committed, line endings included.
    if (sqlFile(name) || name.split('/').some((part) => DOWN.test(part)))
      files.set(name, git(root, ['show', `${ref}:${path}`]));
  }
  return files;
}

// The image of the clean database is the one `compose.yaml` runs locally (ADR-033): one home for the version.
function postgresImage(root: string): string {
  const match = /^\s+image:\s*(postgres:\S+)\s*$/m.exec(
    readFileSync(`${root}/compose.yaml`, 'utf8'),
  );
  if (!match?.[1]) throw new Error('compose.yaml has no postgres image');
  return match[1];
}

const PASSWORD = 'check';
// What DigitalOcean provides before the bootstrap: doadmin is not a superuser (docs/runbooks/bfdb-postgres.md); the
// three roles come from `doctl databases user create` with LOGIN and nothing else, and doadmin may act as each and
// rename it (ADR-091 item 5, the same grants as deploy/local/postgres/init).
const PLATFORM_SQL = `CREATE ROLE doadmin LOGIN CREATEROLE CREATEDB REPLICATION BYPASSRLS PASSWORD '${PASSWORD}';
CREATE ROLE migrator LOGIN PASSWORD '${PASSWORD}';
CREATE ROLE app LOGIN PASSWORD '${PASSWORD}';
CREATE ROLE monitor LOGIN PASSWORD '${PASSWORD}';
GRANT migrator, app, monitor TO doadmin WITH ADMIN OPTION, INHERIT TRUE, SET TRUE;
CREATE DATABASE bf OWNER doadmin;`;

// The bootstrap of this checkout (not of the repository under test: its migrations are what is checked, the bootstrap is
// what the Job runs). It needs the packages it imports built (`pnpm migrations:check` and `:test` build them first).
const BOOTSTRAP = resolve(import.meta.dirname, '../apps/backend/scripts/db/bootstrap.ts');

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

function docker(args: string[], input?: string) {
  return spawnSync('docker', args, { encoding: 'utf8', input });
}

// One file of the setup as a role against a database; throws with psql's own message when it fails.
function runAs(container: string, role: string, database: string, sql: string): void {
  const run = docker(
    [
      'exec',
      '-i',
      '-e',
      `PGPASSWORD=${PASSWORD}`,
      container,
      'psql',
      '-X',
      '-q',
      '-h',
      '127.0.0.1',
      '-U',
      role,
      '-d',
      database,
      '-v',
      'ON_ERROR_STOP=1',
      '-f',
      '-',
    ],
    sql,
  );
  if (run.status !== 0) {
    throw new Error(`setup as ${role} in ${database} failed\n${run.stderr.trim()}`);
  }
}

// The port the container publishes on the loopback: the bootstrap connects to it from the host, like the Job does.
function publishedPort(container: string): number {
  const published = docker(['port', container, '5432/tcp']).stdout.trim().split('\n')[0] ?? '';
  const port = Number(published.slice(published.lastIndexOf(':') + 1));
  if (!(port > 0)) throw new Error(`no published port for ${container}`);
  return port;
}

function setUpBfdbModel(container: string): void {
  runAs(container, 'postgres', 'postgres', PLATFORM_SQL);
  const run = spawnSync(process.execPath, [BOOTSTRAP], {
    encoding: 'utf8',
    env: {
      DB_ADMIN_HOST: '127.0.0.1',
      DB_ADMIN_PORT: String(publishedPort(container)),
      DB_ADMIN_NAME: 'bf',
      DB_ADMIN_SSL_MODE: 'disable',
      DB_ADMIN_USER: 'doadmin',
      DB_ADMIN_PASSWORD: PASSWORD,
      DB_PASSWORD: PASSWORD,
      BOOTSTRAP_PASSWORD_BF_BACKEND: PASSWORD,
      BOOTSTRAP_PASSWORD_BF_DEBEZIUM: PASSWORD,
    },
  });
  if (run.status !== 0) {
    throw new Error(`the bootstrap failed\n${run.stdout}${run.stderr}`.trim());
  }
}

async function withDatabase<T>(image: string, use: (container: string) => Promise<T>): Promise<T> {
  const container = `bf-migrations-${process.pid}`;
  // No init scripts are mounted: the platform is set up below and the bootstrap does the rest. The port is published on
  // the loopback only, for the bootstrap that runs on the host; wal_level is the one of bfdb.
  const started = docker([
    'run',
    '-d',
    '--rm',
    '--name',
    container,
    '-e',
    `POSTGRES_PASSWORD=${PASSWORD}`,
    '-p',
    '127.0.0.1::5432',
    image,
    '-c',
    'wal_level=logical',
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
    setUpBfdbModel(container);
    return await use(container);
  } finally {
    docker(['rm', '-f', container]);
  }
}

function apply(container: string, name: string, sql: string): string | undefined {
  const run = docker(
    [
      'exec',
      '-i',
      '-e',
      `PGPASSWORD=${PASSWORD}`,
      '-e',
      `PGOPTIONS=${APPLY_OPTIONS}`,
      container,
      ...applyCommand(name),
    ],
    sql,
  );
  return run.status === 0
    ? undefined
    : `${name}: ${run.stderr.trim() || `psql exited with ${run.status}`}`;
}

export async function check(root: string, baseRef: string): Promise<number> {
  const changed = git(root, ['diff', '--name-only', `${baseRef}...HEAD`, '--', CONTRACT.dir])
    .split('\n')
    .filter(Boolean);
  if (changed.length === 0) {
    console.log(`check-migrations: no change under ${CONTRACT.dir}, skipped`);
    return 0;
  }
  const mergeBase = git(root, ['merge-base', baseRef, 'HEAD']).trim();
  const base = readTree(root, mergeBase);
  const head = readTree(root, 'HEAD');
  const result = plan(base, head);
  if (result.errors.length > 0) {
    console.error(
      `check-migrations: ${result.errors.length} problem(s)\n${result.errors.join('\n')}`,
    );
    return 1;
  }
  const failures = await withDatabase(postgresImage(root), async (container) => {
    const found: string[] = [];
    for (const [stage, names, source] of [
      ['base', result.applyFirst, base],
      ['pull request', result.applyThen, head],
    ] as const) {
      for (const name of names) {
        const failure = apply(container, name, source.get(name) ?? '');
        if (failure) {
          found.push(`${stage}: ${failure}`);
          return found;
        }
      }
    }
    return found;
  });
  if (failures.length > 0) {
    console.error(
      `check-migrations: a migration failed on a clean database\n${failures.join('\n')}`,
    );
    return 1;
  }
  console.log(
    `check-migrations: OK (${result.applyFirst.length} of the base branch, then ${result.applyThen.length} of the pull request)`,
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
