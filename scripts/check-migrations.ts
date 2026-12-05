// Migration check of CI (ADR-024, ADR-019 items 22, 23). It runs only when the pull request touches the
// migrations, a persistence model, drizzle.config.ts or database/schema, and it never needs a credential: the
// database is a throwaway container.
//
// 1. History: no `down` file (ADR-018), no migration of the base branch edited or deleted, every SQL file in the
//    journal and every journal entry a file, a `*.nTx.sql` file holds one statement of the allowed kinds (ADR-019
//    item 5), CONCURRENTLY nowhere else.
// 2. drizzle-kit (where the project has drizzle.config.ts): `generate` creates no new file, `check` passes,
//    database/schema/<name> equals `pnpm db:schema` (R24).
// 3. Database: a container set up like bfdb (ADR-018: one login doadmin, not a superuser, owning the backend's database;
//    the runner creates the schema app), the migration runner applies the platform migrations and the backend's of the
//    base branch, then those of the pull request, then runs once more and must apply nothing.
//
// Two kinds of history (ADR-019 items 3, 14): the platform migrations of @bf/migrate, which every backend's database
// applies first, and each backend's own (malbe: mal, cpbe: cp). The platform is checked once when the pull request
// touches it, and then every backend's database is checked with it; otherwise only a backend whose files changed.
//
//   node scripts/check-migrations.ts [--base <ref>] [--root <repo>]
//
// The base is the merge base of `--base` (default `$BASE_REF`, then `origin/main`) and HEAD, so the check sees what the
// pull request changes and nothing that landed on `main` after it branched.
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  existsSync,
  globSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
// The runner from its source: the check reads the pull request's runner without building the package.
import { migrate, PLATFORM_PREFIX, sha256 } from '../packages/migrate/src/migrate.ts';

/** Each backend and the database it owns on bfdb (ADR-018). */
export const DATABASE_OF: Readonly<Record<string, string>> = { malbe: 'mal', cpbe: 'cp' };

const JOURNAL = 'meta/_journal.json';
const NO_TRANSACTION_SUFFIX = '.nTx.sql';

/** Who owns a migration history and the models drizzle-kit reads for it. */
export interface Project {
  readonly name: string;
  /** The migrations directory. */
  readonly dir: string;
  /** Where drizzle.config.ts, the models and scripts/schema-export.ts are. */
  readonly project: string;
  /** The glob of the persistence models, relative to `project`. */
  readonly models: string;
  /** What makes the check run: the migrations and everything drizzle-kit reads or writes. */
  readonly watched: RegExp;
}

/** The platform migrations of @bf/migrate (ADR-019 item 3). */
export const PLATFORM: Project = {
  name: 'platform',
  dir: 'packages/migrate/migrations',
  project: 'packages/migrate',
  models: './models/*.persistence-model.ts',
  watched:
    /^(packages\/migrate\/migrations\/|packages\/migrate\/drizzle\.config\.ts$|packages\/migrate\/models\/|database\/schema\/platform\/)/,
};

export function contract(backend: string): Project & { readonly database: string } {
  return {
    name: backend,
    dir: `apps/${backend}/migrations`,
    project: `apps/${backend}`,
    models: './src/**/*.persistence-model.ts',
    database: DATABASE_OF[backend] ?? backend,
    watched: new RegExp(
      `^(apps/${backend}/migrations/|apps/${backend}/drizzle\\.config\\.ts$|database/schema/${backend}/|apps/${backend}/src/.*\\.persistence-model\\.ts$)`,
    ),
  };
}
type Contract = ReturnType<typeof contract>;

/** Every file of the migrations directory, by its path inside it. */
export type Tree = Map<string, string>;

export type Plan = { errors: string[]; base: string[]; added: string[] };

/**
 * SHELL-1 moved the platform migrations out of each backend into @bf/migrate. A base branch from before the move holds
 * them in apps/<backend>/migrations under their bare names, and a database migrated from it records them so; the owner
 * renames those rows once (docs/runbooks/bfdb-postgres.md). A migration of the backend's base counts as moved when the
 * base has no platform migration at all and the pull request's platform holds a file of that name. A moved file may
 * change its comments only, and the check renames its row between the base and the pull request as the owner does.
 */
export function moved(basePlatform: Tree, baseApp: Tree, headPlatform: Tree): string[] {
  if ([...basePlatform.keys()].some(isMigration)) return [];
  return [...baseApp.keys()].filter((name) => isMigration(name) && headPlatform.has(name)).sort();
}

/** The one-time rename of a moved file's row: its platform name and the hash of its file now. */
export function renameSql(name: string, sql: string): string {
  const quoted = (text: string) => `'${text.replaceAll("'", "''")}'`;
  return `UPDATE migrations.history SET name = ${quoted(PLATFORM_PREFIX + name)}, sha256 = ${quoted(sha256(sql))} WHERE name = ${quoted(name)};`;
}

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
function drizzleErrors(root: string, target: Project): string[] {
  const project = join(root, target.project);
  if (!existsSync(join(project, 'drizzle.config.ts'))) return [];
  const errors: string[] = [];
  const kit = join(project, 'node_modules/.bin/drizzle-kit');
  const out = mkdtempSync(join(tmpdir(), 'check-migrations-out-'));
  try {
    const source = join(root, target.dir);
    if (existsSync(source)) cpSync(source, out, { recursive: true });
    const before = listFiles(out);
    // Without a model there is nothing to generate, and drizzle-kit refuses an empty schema: a backend before its
    // first business table (ADR-019 item 9).
    if (globSync(target.models, { cwd: project }).length > 0) {
      const generate = spawnSync(
        kit,
        [
          ...['generate', '--dialect', 'postgresql', '--schema', target.models],
          ...['--out', relative(project, out)],
        ],
        { cwd: project, encoding: 'utf8' },
      );
      if (generate.status !== 0)
        errors.push(`drizzle-kit generate failed\n${generate.stdout}${generate.stderr}`);
    }
    const created = listFiles(out).filter((name) => !before.includes(name));
    if (created.length > 0) {
      errors.push(
        `the schema has changes no migration holds (drizzle-kit generate created ${created.join(', ')}); run \`pnpm db:generate:${target.name} --name=<name>\` and commit the result`,
      );
    }
    const check = spawnSync(
      kit,
      ['check', '--dialect', 'postgresql', '--out', relative(project, join(root, target.dir))],
      { cwd: project, encoding: 'utf8' },
    );
    if (check.status !== 0) errors.push(`drizzle-kit check failed\n${check.stdout}${check.stderr}`);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
  const schema = spawnSync(
    process.execPath,
    [join(project, 'scripts/schema-export.ts'), '--check'],
    { encoding: 'utf8' },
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

/** The clean database: the runner's URL, and `sql` runs a script there as doadmin, as the owner does by hand. */
export interface Database {
  readonly url: string;
  readonly sql: (script: string) => void;
}

export async function withDatabase<T>(
  image: string,
  database: string,
  use: (db: Database) => Promise<T>,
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
    return await use({
      url: `postgres://doadmin:${PASSWORD}@127.0.0.1:${port}/${database}?sslmode=disable&options=-c%20search_path%3Dpublic`,
      sql: (script) => runAs(container, 'doadmin', database, script),
    });
  } finally {
    docker(['rm', '-f', container]);
  }
}

const reason = (error: unknown) => (error as Error).message.replace(/^migrate: /, '');

const report = (name: string, errors: string[]): number => {
  if (errors.length === 0) return 0;
  console.error(`check-migrations ${name}: ${errors.length} problem(s)\n${errors.join('\n')}`);
  return 1;
};

export async function check(root: string, baseRef: string): Promise<number> {
  const changed = git(root, ['diff', '--name-only', `${baseRef}...HEAD`]).split('\n');
  const mergeBase = git(root, ['merge-base', baseRef, 'HEAD']).trim();
  const platform = {
    base: readTree(root, mergeBase, PLATFORM.dir),
    head: readTree(root, 'HEAD', PLATFORM.dir),
  };
  const platformChanged = changed.some((path) => PLATFORM.watched.test(path));
  let status = 0;
  if (platformChanged) {
    status = report(PLATFORM.name, [
      ...plan(platform.base, platform.head).errors,
      ...drizzleErrors(root, PLATFORM),
    ]);
    if (status === 0) console.log(`check-migrations ${PLATFORM.dir}: history and schema OK`);
  }
  for (const backend of Object.keys(DATABASE_OF)) {
    const target = contract(backend);
    if (!platformChanged && !changed.some((path) => target.watched.test(path))) {
      console.log(
        `check-migrations ${target.project}: no change to the migrations or the schema, skipped`,
      );
      continue;
    }
    // A broken platform history fails every database; it was reported once above.
    if (status !== 0 && platformChanged) continue;
    if ((await checkBackend(root, mergeBase, target, platform)) !== 0) status = 1;
  }
  return status;
}

async function checkBackend(
  root: string,
  mergeBase: string,
  target: Contract,
  platform: { base: Tree; head: Tree },
): Promise<number> {
  const name = `check-migrations ${target.project}`;
  const base = readTree(root, mergeBase, target.dir);
  const head = readTree(root, 'HEAD', target.dir);
  const move = moved(platform.base, base, platform.head);
  const errors = [
    ...plan(new Map([...base].filter(([file]) => !move.includes(file))), head).errors,
    ...move
      .filter(
        (file) =>
          statements(base.get(file) ?? '').join(';') !==
          statements(platform.head.get(file) ?? '').join(';'),
      )
      .map(
        (file) =>
          `${file}: moved to ${PLATFORM.dir} with other statements; only its comments may change`,
      ),
    ...drizzleErrors(root, target),
  ];
  if (report(target.project, errors) !== 0) return 1;
  const scratch = mkdtempSync(join(tmpdir(), 'check-migrations-trees-'));
  const counts = { base: 0, head: 0 };
  try {
    const dirs = {
      basePlatform: writeTree(platform.base, join(scratch, 'base-platform')),
      baseApp: writeTree(base, join(scratch, 'base')),
      headPlatform: writeTree(platform.head, join(scratch, 'head-platform')),
      headApp: writeTree(head, join(scratch, 'head')),
    };
    const failure = await withDatabase(postgresImage(root), target.database, async (db) => {
      try {
        counts.base = (
          await migrate(db.url, dirs.baseApp, { platform: dirs.basePlatform })
        ).applied.length;
      } catch (error) {
        return `base: ${reason(error)}`;
      }
      try {
        if (move.length > 0)
          db.sql(move.map((file) => renameSql(file, platform.head.get(file) ?? '')).join('\n'));
      } catch (error) {
        return `renaming the moved rows: ${(error as Error).message}`;
      }
      try {
        counts.head = (
          await migrate(db.url, dirs.headApp, { platform: dirs.headPlatform })
        ).applied.length;
      } catch (error) {
        return `pull request: ${reason(error)}`;
      }
      try {
        const again = await migrate(db.url, dirs.headApp, { platform: dirs.headPlatform });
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
  const movedNote =
    move.length > 0 ? `, ${move.length} moved to the platform and renamed between them` : '';
  console.log(
    `${name}: OK (${counts.base} of the base branch, then ${counts.head} of the pull request${movedNote}, a second run applied nothing)`,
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
