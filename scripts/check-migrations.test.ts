// Proves the migration check on fixtures (ADR-024, ADR-019 items 22, 23): it skips when nothing changed, refuses `down` files,
// edits of applied migrations and a journal that disagrees with the files, and applies base then pull request with the
// runner to a real clean Postgres, twice. The runner's own guarantees (an edited applied file stops it, a second
// runner waits for the first) are proved here too, on the same container. The database cases need Docker.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  cpSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { after, describe, it } from 'node:test';
import { migrate, sha256 } from '../packages/migrate/src/migrate.ts';
import {
  contract,
  moved,
  PLATFORM,
  plan,
  renameSql,
  statements,
  withDatabase,
} from './check-migrations.ts';

// A git hook of a linked worktree runs with GIT_DIR set. Inherited by `git init` in a scratch directory, it would
// re-initialise the real repository and write core.worktree into its config; the scratch repositories see no GIT_*.
for (const key of Object.keys(process.env).filter((name) => name.startsWith('GIT_'))) {
  Reflect.deleteProperty(process.env, key);
}

// The fixtures are histories of one backend; the other has no change and is skipped.
const CONTRACT = contract('malbe');

const here = import.meta.dirname;
const fixtures = join(here, 'fixtures/migrations');
const script = join(here, 'check-migrations.ts');
const compose = resolve(here, '../compose.yaml');

const hasDocker = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
const database = { skip: hasDocker ? false : 'docker is not available' };

const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], {
    cwd,
    stdio: 'pipe',
  });

// The journal drizzle-kit would write for the SQL files of a directory, in name order.
function writeJournal(dir: string): void {
  const tags = readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort()
    .map((name) => name.slice(0, -'.sql'.length));
  mkdirSync(join(dir, 'meta'), { recursive: true });
  writeFileSync(join(dir, 'meta/_journal.json'), journal(tags));
}

const journal = (tags: string[]) =>
  JSON.stringify({ version: '7', dialect: 'postgresql', entries: tags.map((tag) => ({ tag })) });

// A repository with `main` holding `<fixture>/base` and a branch `pr` holding `<fixture>/pr`, each with its journal.
// The fixtures are histories of the backend; the platform of @bf/migrate has none unless `edit` writes one.
function repository(name: string, edit?: (root: string) => void): string {
  const root = mkdtempSync(join(tmpdir(), 'check-migrations-'));
  const dir = join(root, CONTRACT.dir);
  git(root, 'init', '-q', '-b', 'main');
  cpSync(compose, join(root, 'compose.yaml'));
  mkdirSync(dir, { recursive: true });
  cpSync(join(fixtures, name, 'base'), dir, { recursive: true });
  writeJournal(dir);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'base');
  git(root, 'checkout', '-q', '-b', 'pr');
  rmSync(dir, { recursive: true });
  mkdirSync(dir, { recursive: true });
  cpSync(join(fixtures, name, 'pr'), dir, { recursive: true });
  writeJournal(dir);
  edit?.(root);
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'pr');
  return root;
}

function run(root: string) {
  const result = spawnSync('node', [script, '--root', root, '--base', 'main'], {
    encoding: 'utf8',
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}

const roots: string[] = [];
const make = (name: string, edit?: (root: string) => void) => {
  const root = repository(name, edit);
  roots.push(root);
  return root;
};
after(() => roots.forEach((root) => rmSync(root, { recursive: true, force: true })));

// A tree with the journal listing its SQL files, as drizzle-kit leaves it.
const tree = (entries: [string, string][]) => {
  const tags = entries.filter(([name]) => name.endsWith('.sql')).map(([name]) => name.slice(0, -4));
  return new Map([...entries, ['meta/_journal.json', journal(tags.sort())]]);
};

describe('plan: what a pull request may do to the history', () => {
  const base = tree([['0000_a.sql', 'select 1;']]);

  it('applies the base, then only what the pull request adds, in name order', () => {
    const head = tree([
      ['0000_a.sql', 'select 1;'],
      ['0002_c.sql', 'select 3;'],
      ['0001_b.sql', 'select 2;'],
    ]);
    assert.deepEqual(plan(base, head), {
      errors: [],
      base: ['0000_a.sql'],
      added: ['0001_b.sql', '0002_c.sql'],
    });
  });

  it('refuses a file missing from the journal and a journal entry without a file', () => {
    const head = new Map([...base, ['0001_b.sql', 'select 2;']]);
    assert.match(plan(base, head).errors.join('\n'), /0001_b\.sql: not in meta\/_journal\.json/);
    const ghost = new Map([
      ['0000_a.sql', 'select 1;'],
      ['meta/_journal.json', journal(['0000_a', '0001_x'])],
    ]);
    assert.match(
      plan(base, ghost).errors.join('\n'),
      /0001_x\.sql: in meta\/_journal\.json but missing/,
    );
  });

  it('lets a repeatable file change: it is not a migration', () => {
    const head = new Map([...base, ['repeatable/publication.sql', 'select 2;']]);
    const next = new Map([...head, ['repeatable/publication.sql', 'select 3;']]);
    assert.deepEqual(plan(head, next).errors, []);
  });

  it('refuses a down file, in any spelling', () => {
    for (const name of ['0001_b.down.sql', '0001_b_down.sql', 'down/0001_b.sql', 'down.sql']) {
      const { errors } = plan(base, new Map([...base, [name, 'select 2;']]));
      assert.match(errors[0] ?? '', /down migrations are forbidden/, name);
    }
  });

  it('does not take a word that merely contains "down" for a down file', () => {
    const head = tree([
      ['0000_a.sql', 'select 1;'],
      ['0001_markdown.sql', 'select 2;'],
    ]);
    assert.deepEqual(plan(base, head).errors, []);
  });

  it('refuses an edited and a deleted migration of the base branch', () => {
    assert.match(plan(base, tree([['0000_a.sql', 'select 9;']])).errors[0] ?? '', /edited/);
    assert.match(plan(base, tree([])).errors[0] ?? '', /deleted/);
  });
});

describe('plan: a migration that cannot run in a transaction (ADR-019 item 18)', () => {
  const first: [string, string] = ['0000_a.sql', 'create table a (x int);'];
  const base = tree([first]);
  const added = (name: string, sql: string) => plan(base, tree([first, [name, sql]])).errors;

  it('accepts one CONCURRENTLY statement or the slot in a .nTx.sql file, comments aside', () => {
    for (const sql of [
      '-- why\nCREATE INDEX CONCURRENTLY a_x ON a (x);',
      'create unique index concurrently if not exists a_x on a (x)',
      'DROP INDEX CONCURRENTLY a_x;',
      '/* rebuild */ REINDEX INDEX CONCURRENTLY a_x;',
      "SELECT pg_create_logical_replication_slot('s', 'pgoutput');",
    ]) {
      assert.deepEqual(added('0001_a_x.nTx.sql', sql), [], sql);
    }
  });

  it('refuses a .nTx.sql file with more than one statement or another statement', () => {
    for (const sql of [
      'CREATE INDEX CONCURRENTLY a_x ON a (x); CREATE INDEX CONCURRENTLY a_y ON a (x);',
      'CREATE INDEX a_x ON a (x);',
      'alter table a add column y int;',
    ]) {
      assert.match(added('0001_a.nTx.sql', sql)[0] ?? '', /exactly one/, sql);
    }
  });

  it('refuses CONCURRENTLY in an ordinary file and names the way out', () => {
    assert.match(
      added('0001_a_x.sql', 'CREATE INDEX CONCURRENTLY a_x ON a (x);')[0] ?? '',
      /nTx\.sql/,
    );
  });

  it('does not take CONCURRENTLY in a comment for a statement', () => {
    assert.deepEqual(
      added('0001_a_x.sql', '-- not concurrently, it is small\nCREATE INDEX a_x ON a (x);'),
      [],
    );
  });

  it('reads statements without their comments', () => {
    assert.deepEqual(statements('a; -- b;\n /* c; */ d;'), ['a', 'd']);
  });
});

describe('one history per backend (malbe: mal, cpbe: cp)', () => {
  it('watches the files of its own backend and names its own database', () => {
    const cp = contract('cpbe');
    assert.equal(cp.database, 'cp');
    assert.equal(CONTRACT.database, 'mal');
    for (const path of [
      'apps/cpbe/migrations/0003_x.sql',
      'apps/cpbe/drizzle.config.ts',
      'database/schema/cpbe/deo.sql',
      'apps/cpbe/src/routes/infrastructure/route.persistence-model.ts',
    ]) {
      assert.ok(cp.watched.test(path), path);
      assert.equal(CONTRACT.watched.test(path), false, path);
    }
  });
});

describe('the platform history of @bf/migrate (ADR-019 item 3)', () => {
  it('watches the platform migrations, models and schema, none of a backend', () => {
    for (const path of [
      'packages/migrate/migrations/0003_x.sql',
      'packages/migrate/migrations/repeatable/publication.sql',
      'packages/migrate/drizzle.config.ts',
      'packages/migrate/models/deo.persistence-model.ts',
      'database/schema/platform/deo.sql',
    ]) {
      assert.ok(PLATFORM.watched.test(path), path);
      assert.equal(CONTRACT.watched.test(path), false, path);
    }
    assert.equal(PLATFORM.watched.test('packages/migrate/src/migrate.ts'), false);
  });

  it('counts a base migration as moved only while the base has no platform migration', () => {
    const app = tree([['0000_a.sql', 'select 1;']]);
    const head = tree([['0000_a.sql', '-- now platform\nselect 1;']]);
    assert.deepEqual(moved(new Map(), app, head), ['0000_a.sql']);
    assert.deepEqual(moved(tree([['0000_p.sql', 'select 0;']]), app, head), []);
    assert.deepEqual(moved(new Map(), app, tree([['0000_b.sql', 'select 1;']])), []);
  });

  it("renames a moved row as the owner's one-time UPDATE does: the platform name and the new hash", () => {
    assert.equal(
      renameSql('0000_a.sql', 'select 1;'),
      `UPDATE migrations.history SET name = 'platform/0000_a.sql', sha256 = '${sha256('select 1;')}' WHERE name = '0000_a.sql';`,
    );
  });
});

describe('check-migrations: without a database', () => {
  it('skips when the pull request touches neither the migrations nor the schema', () => {
    const root = make('no-change', (repo) =>
      writeFileSync(join(repo, 'NOTE.md'), 'outside the migrations directory\n'),
    );
    const { status, output } = run(root);
    assert.equal(status, 0, output);
    assert.match(output, /skipped/);
  });

  it('fails on a down file before it starts a database', () => {
    const { status, output } = run(make('down-file'));
    assert.equal(status, 1);
    assert.match(output, /0001_orders\.down\.sql: down migrations are forbidden/);
  });

  it('fails when a migration of the base branch is edited or deleted', () => {
    assert.match(run(make('edited-base')).output, /0000_users\.sql: .*edited/);
    assert.match(run(make('deleted-base')).output, /0000_users\.sql: .*deleted/);
  });
});

describe('check-migrations: on a clean Postgres', database, () => {
  it('applies the base and then a migration that depends on it', () => {
    const { status, output } = run(make('valid'));
    assert.equal(status, 0, output);
    assert.match(
      output,
      /OK \(1 of the base branch, then 1 of the pull request, a second run applied nothing\)/,
    );
  });

  it('builds an index CONCURRENTLY from a .nTx.sql file', () => {
    const { status, output } = run(make('concurrent-index'));
    assert.equal(status, 0, output);
    assert.match(
      output,
      /OK \(1 of the base branch, then 1 of the pull request, a second run applied nothing\)/,
    );
  });

  it('runs as doadmin with the search_path public, so a table without a schema lands in public (ADR-019 items 14-17, 20, 21)', () => {
    const { status, output } = run(make('unqualified-in-public'));
    assert.equal(status, 0, output);
  });

  it('fails on a migration that needs more than doadmin has, as on bfdb', () => {
    const { status, output } = run(make('beyond-doadmin'));
    assert.equal(status, 1);
    assert.match(output, /pull request: 0001_role\.sql failed: .*permission denied to create role/);
  });

  it('fails on a migration that errors, and names the file and the error', () => {
    const { status, output } = run(make('sql-error'));
    assert.equal(status, 1);
    assert.match(output, /pull request: 0001_orders\.sql failed: .*customers/);
  });
});

// SHELL-1: the platform migrations leave apps/<backend>/migrations for packages/migrate/migrations.
const PLATFORM_DIR = 'packages/migrate/migrations';
const USERS = readFileSync(join(fixtures, 'valid/base/0000_users.sql'), 'utf8');
const moveToPlatform = (platformSql: string) => (root: string) => {
  const app = join(root, CONTRACT.dir);
  rmSync(join(app, '0000_users.sql'));
  writeJournal(app);
  mkdirSync(join(root, PLATFORM_DIR), { recursive: true });
  writeFileSync(join(root, PLATFORM_DIR, '0000_users.sql'), platformSql);
  writeJournal(join(root, PLATFORM_DIR));
};

describe('check-migrations: the platform migrations on a clean Postgres', database, () => {
  it('accepts a base migration moved to the platform with new comments, renaming its row in between', () => {
    const root = make('valid', moveToPlatform(`-- every database needs it\n${USERS}`));
    const { status, output } = run(root);
    assert.equal(status, 0, output);
    assert.match(
      output,
      /apps\/malbe: OK \(1 of the base branch, then 1 of the pull request, 1 moved to the platform and renamed between them, a second run applied nothing\)/,
    );
  });

  it('refuses a moved migration whose statements changed', () => {
    const root = make('valid', moveToPlatform('CREATE TABLE users (id bigint PRIMARY KEY);'));
    const { status, output } = run(root);
    assert.equal(status, 1);
    assert.match(
      output,
      /0000_users\.sql: moved to packages\/migrate\/migrations with other statements/,
    );
  });

  it('checks the database of every backend when only the platform changes', () => {
    const root = make('no-change', (repo) => {
      mkdirSync(join(repo, PLATFORM_DIR), { recursive: true });
      writeFileSync(join(repo, PLATFORM_DIR, '0000_outbox.sql'), 'CREATE TABLE outbox (x int);');
      writeJournal(join(repo, PLATFORM_DIR));
    });
    const { status, output } = run(root);
    assert.equal(status, 0, output);
    assert.match(output, /packages\/migrate\/migrations: history and schema OK/);
    assert.match(output, /apps\/malbe: OK \(1 of the base branch, then 1 of the pull request/);
    assert.match(output, /apps\/cpbe: OK \(0 of the base branch, then 1 of the pull request/);
  });
});

describe('the runner on a clean Postgres (ADR-019 items 14-17, 20, 21)', database, () => {
  const dir = (files: Record<string, string>) => {
    const at = mkdtempSync(join(tmpdir(), 'runner-'));
    roots.push(at);
    for (const [name, sql] of Object.entries(files)) writeFileSync(join(at, name), sql);
    writeJournal(at);
    return at;
  };
  // The runner's own guarantees on a backend's directory alone; the platform has its own test below.
  const none = { platform: join(tmpdir(), 'no-platform-migrations') };

  it('stops on an applied file that was edited, and names it', async () => {
    await withDatabase('postgres:18.6', CONTRACT.database, async ({ url }) => {
      const at = dir({ '0000_a.sql': 'CREATE TABLE a (x int);' });
      await migrate(url, at, none);
      writeFileSync(join(at, '0000_a.sql'), 'CREATE TABLE a (x bigint);');
      await assert.rejects(
        migrate(url, at, none),
        /0000_a\.sql: applied with sha256 \w+, the file now has \w+/,
      );
    });
  });

  it('lets a second runner wait for the first, so a file is applied once', async () => {
    await withDatabase('postgres:18.6', CONTRACT.database, async ({ url }) => {
      const at = dir({ '0000_slow.sql': 'SELECT pg_sleep(1);\nCREATE TABLE slow (x int);' });
      const runs = await Promise.all([migrate(url, at, none), migrate(url, at, none)]);
      assert.deepEqual(runs.map((r) => r.applied.length).sort(), [0, 1]);
    });
  });

  it('runs a .nTx.sql file outside a transaction and rolls back a failing plain file whole', async () => {
    await withDatabase('postgres:18.6', CONTRACT.database, async ({ url }) => {
      const at = dir({
        '0000_t.sql': 'CREATE TABLE t (x int);',
        '0001_t_x.nTx.sql': 'CREATE INDEX CONCURRENTLY t_x ON t (x);',
        '0002_bad.sql':
          'CREATE TABLE half (x int);\n--> statement-breakpoint\nSELECT * FROM missing;',
      });
      await assert.rejects(migrate(url, at, none), /0002_bad\.sql failed: .*missing/);
      rmSync(join(at, '0002_bad.sql'));
      writeJournal(at);
      const again = await migrate(url, at, none);
      assert.deepEqual(again.applied, [], 'the index and the table were recorded on the first run');
    });
  });
});

describe('the platform migrations of @bf/migrate on a clean Postgres', database, () => {
  it('records them as platform/<file> before the backend, and refuses the bare names a base before SHELL-1 left', async () => {
    await withDatabase('postgres:18.6', CONTRACT.database, async ({ url, sql }) => {
      const app = mkdtempSync(join(tmpdir(), 'runner-app-'));
      roots.push(app);
      writeFileSync(join(app, '0000_orders.sql'), 'CREATE TABLE app.orders (id uuid PRIMARY KEY);');
      writeJournal(app);
      const first = await migrate(url, app);
      assert.deepEqual(first.applied, [
        'platform/0000_outbox_and_heartbeat.sql',
        'platform/0001_heartbeat_row_and_debezium_offsets.sql',
        'platform/0002_slot.nTx.sql',
        '0000_orders.sql',
      ]);
      assert.deepEqual(first.repeatable, ['platform/repeatable/publication.sql']);
      assert.deepEqual((await migrate(url, app)).applied, []);
      // A database migrated before the move: its rows carry the bare names until the owner renames them.
      sql("UPDATE migrations.history SET name = substr(name, 10) WHERE name LIKE 'platform/%';");
      await assert.rejects(
        migrate(url, app),
        /0000_outbox_and_heartbeat\.sql: applied under its bare name/,
      );
    });
  });
});

describe('check-migrations: the environment', () => {
  it('has Docker in CI, so that the database cases cannot be skipped there', () => {
    if (process.env['CI']) assert.ok(hasDocker, 'CI must run the database cases');
  });
});
