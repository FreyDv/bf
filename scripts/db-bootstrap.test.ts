// The bootstrap of the database (ADR-091, ADR-094) on a real Postgres that mirrors bfdb: doadmin is not a superuser, and
// the roles migrator, app and monitor come from the platform, so doadmin may rename them. Proves what ADR-091
// Confirmation asks: two runs in a row and the second changes nothing, the attributes and memberships of ADR-091 item 1,
// a refusal without the rights of the login, a login with the hash, and no password in the output; and the cases of
// ADR-094: the state the old database/roles/01-03 left on bfdb ends the same as a clean database, a missing password.
// Needs Docker and `pnpm build` of the packages the script imports (`pnpm db:bootstrap:test` does it); the image is the
// one compose.yaml runs (ADR-033). The role logins go through the address of the container, where the image requires a
// password; on 127.0.0.1 inside it every login is trusted.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { after, before, describe, it } from 'node:test';

const root = resolve(import.meta.dirname, '..');
const script = join(root, 'apps/backend/scripts/db/bootstrap.ts');
const initDirectory = join(root, 'deploy/local/postgres/init');
const fixtureDirectory = join(root, 'scripts/fixtures/bfdb-after-old-roles');
const image = /^\s+image:\s*(postgres:\S+)\s*$/m.exec(
  readFileSync(join(root, 'compose.yaml'), 'utf8'),
)?.[1];

const hasDocker = spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0;
const SUPERUSER_PASSWORD = 'super_test_only';
// The password of doadmin and of the old roles in deploy/local/postgres/init.
const LOCAL = 'bf_local_only';
// What the bootstrap sets in these tests; unusual characters on purpose.
const MIGRATOR_PASSWORD = `mig'rator "pw" $1 \\ %s`;
const BACKEND_PASSWORD = `back'end "pw" $2 \\ %s`;
const DEBEZIUM_PASSWORD = `debe'zium "pw" $3 \\ %s`;

interface Cluster {
  name: string;
  hostPort: number;
  address: string;
}

const docker = (args: string[], input?: string) =>
  spawnSync('docker', args, { encoding: 'utf8', input });

const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));

const ids: string[] = [];

async function startCluster(label: string, withInit: boolean): Promise<Cluster> {
  assert.ok(image, 'compose.yaml has no postgres image');
  const name = `bf-bootstrap-${label}-${process.pid}`;
  ids.push(name);
  const started = docker([
    'run',
    '-d',
    '--rm',
    '--name',
    name,
    '-e',
    `POSTGRES_PASSWORD=${SUPERUSER_PASSWORD}`,
    ...(withInit
      ? ['-e', 'POSTGRES_DB=bf_dev', '-v', `${initDirectory}:/docker-entrypoint-initdb.d:ro`]
      : []),
    '-p',
    '127.0.0.1::5432',
    image,
    '-c',
    'wal_level=logical',
  ]);
  assert.equal(started.status, 0, started.stderr);
  // The image runs a temporary server on the socket, restarts, and only then listens on TCP: ready means TCP.
  for (let attempt = 0; ; attempt += 1) {
    if (docker(['exec', name, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres']).status === 0)
      break;
    if (attempt >= 90) throw new Error(`${image} did not become ready`);
    await sleep(1000);
  }
  const published = docker(['port', name, '5432/tcp']).stdout.trim().split('\n')[0] ?? '';
  const hostPort = Number(published.slice(published.lastIndexOf(':') + 1));
  const address = docker(['exec', name, 'hostname', '-i']).stdout.trim().split(/\s+/)[0] ?? '';
  assert.ok(hostPort > 0 && address !== '', `no port or address for ${name}`);
  return { name, hostPort, address };
}

interface Result {
  status: number | null;
  out: string;
}

/** Runs SQL against a database and returns the exit status and the combined output; `login` picks the connection. */
function psql(
  cluster: Cluster,
  login: { role: string; password: string } | 'superuser',
  database: string,
  sql: string,
  options: string[] = [],
): Result {
  const superuser = login === 'superuser';
  const result = docker(
    [
      'exec',
      '-i',
      '-e',
      `PGPASSWORD=${superuser ? SUPERUSER_PASSWORD : login.password}`,
      ...options.flatMap((option) => ['-e', option]),
      cluster.name,
      'psql',
      '-X',
      '-q',
      '-A',
      '-t',
      '-h',
      superuser ? '127.0.0.1' : cluster.address,
      '-U',
      superuser ? 'postgres' : login.role,
      '-d',
      database,
      '-v',
      'ON_ERROR_STOP=1',
      '-f',
      '-',
    ],
    sql,
  );
  return { status: result.status, out: `${result.stdout}${result.stderr}` };
}

const ok = (...args: Parameters<typeof psql>) => {
  const result = psql(...args);
  assert.equal(result.status, 0, result.out);
  return result.out.trim();
};

const superuser = (cluster: Cluster, database: string, sql: string) =>
  ok(cluster, 'superuser', database, sql);

const logsIn = (cluster: Cluster, role: string, password: string, database: string) =>
  psql(cluster, { role, password }, database, 'select 1;').status === 0;

type Env = Record<string, string | undefined>;

/** The bootstrap script as the Job and `pnpm local:up` run it; the passwords reach it through the environment only. */
function bootstrap(cluster: Cluster, database: string, overrides: Env = {}) {
  const env: Env = {
    DB_ADMIN_HOST: '127.0.0.1',
    DB_ADMIN_PORT: String(cluster.hostPort),
    DB_ADMIN_NAME: database,
    DB_ADMIN_SSL_MODE: 'disable',
    DB_ADMIN_USER: 'doadmin',
    DB_ADMIN_PASSWORD: LOCAL,
    DB_PASSWORD: MIGRATOR_PASSWORD,
    BOOTSTRAP_PASSWORD_BF_BACKEND: BACKEND_PASSWORD,
    BOOTSTRAP_PASSWORD_BF_DEBEZIUM: DEBEZIUM_PASSWORD,
    ...overrides,
  };
  const argv = [script];
  const result = spawnSync(process.execPath, argv, {
    encoding: 'utf8',
    env: Object.fromEntries(
      Object.entries(env).filter((entry): entry is [string, string] => entry[1] !== undefined),
    ),
  });
  return { status: result.status, out: `${result.stdout}${result.stderr}`, argv };
}

const ALL_SECRETS = [LOCAL, MIGRATOR_PASSWORD, BACKEND_PASSWORD, DEBEZIUM_PASSWORD];

/** No password, no hash and no statement text in what a run printed, the arguments it got or the server's log. */
function assertNoSecrets(
  cluster: Cluster,
  run: { out: string; argv: string[] },
  secrets = ALL_SECRETS,
) {
  const logs = docker(['logs', cluster.name]);
  const everything = `${run.out}\n${run.argv.join(' ')}\n${logs.stdout}\n${logs.stderr}`;
  for (const secret of secrets) {
    assert.ok(
      !everything.includes(secret),
      'a password reached the output, the arguments or the log',
    );
  }
  assert.ok(
    !everything.includes('SCRAM-SHA-256$'),
    'a password hash reached the output or the log',
  );
}

// The state the ADR-091 model is about, in one comparable text: the database, its schemas, the default privileges, the
// settings of roles in the database, the roles of the model and the memberships that involve them. ACLs are sorted:
// their order is the order of the grants, which differs between a database that had a past and one that did not. The
// memberships of doadmin in the renamed roles are the platform's, not the bootstrap's, and stay out.
const SNAPSHOT = `
select 'db' k, datdba::regrole::text a, (select string_agg(x::text, ',' order by x::text) from unnest(datacl) x) b
  from pg_database where datname = current_database()
union all select 'schema ' || nspname, nspowner::regrole::text, (select string_agg(x::text, ',' order by x::text) from unnest(nspacl) x)
  from pg_namespace where nspname in ('app', 'migrations', 'public')
union all select 'defacl ' || defaclnamespace::regnamespace || ' ' || defaclobjtype::text, defaclrole::regrole::text,
  (select string_agg(x::text, ',' order by x::text) from unnest(defaclacl) x) from pg_default_acl
union all select 'setting ' || setrole::regrole, setdatabase::text, setconfig::text from pg_db_role_setting
  where setdatabase = (select oid from pg_database where datname = current_database())
union all select 'role ' || rolname, concat_ws(',', case when rolcanlogin then 'login' end,
  case when rolreplication then 'replication' end, case when rolsuper then 'SUPERUSER' end,
  case when rolcreaterole then 'CREATEROLE' end, case when rolcreatedb then 'CREATEDB' end,
  case when rolbypassrls then 'BYPASSRLS' end), rolconnlimit::text from pg_roles where rolname = 'bf' or rolname like 'bf\\_%'
union all select 'member ' || r.rolname || '<-' || m.rolname, concat_ws(',', case when am.admin_option then 'admin' end,
  case when am.inherit_option then 'inherit' end, case when am.set_option then 'set' end), am.grantor::regrole::text
  from pg_auth_members am join pg_roles r on r.oid = am.roleid join pg_roles m on m.oid = am.member
  where (r.rolname = 'bf' or r.rolname like 'bf\\_%' or m.rolname = 'bf' or m.rolname like 'bf\\_%')
    and not (m.rolname = 'doadmin' and r.rolname <> 'bf')
order by 1, 2;`;

const snapshot = (cluster: Cluster, database: string) =>
  superuser(cluster, database, SNAPSHOT).replace(/\|/g, ' | ');

const lines = (text: string) => text.split('\n');

describe('the bootstrap of bfdb', { skip: hasDocker ? false : 'docker is not available' }, () => {
  let model: Cluster;
  let bare: Cluster;
  let fresh: Cluster;

  before(
    async () => {
      [model, bare, fresh] = await Promise.all([
        // The local environment as `pnpm local:up` starts it: doadmin, the old roles and the databases bf_dev, bf_test.
        startCluster('model', true),
        // The platform with nothing of ours: doadmin and an empty database bf, no old roles.
        startCluster('bare', false),
        startCluster('fresh', false),
      ]);
      for (const cluster of [bare, fresh]) {
        superuser(
          cluster,
          'postgres',
          `CREATE ROLE doadmin LOGIN CREATEROLE CREATEDB REPLICATION BYPASSRLS PASSWORD '${LOCAL}';
         CREATE DATABASE bf OWNER doadmin;`,
        );
      }
    },
    { timeout: 180_000 },
  );

  after(() => {
    for (const name of ids) docker(['rm', '-f', name]);
  });

  describe('a database in the state the old database/roles/01-03 left on bfdb, then the local model', () => {
    let afterOldFiles = '';
    const login = (role: string) => ({ role, password: LOCAL });

    before(() => {
      // bfdb as the owner left it (docs/runbooks/bfdb-postgres.md, "Роли и база bf"): the same three files, in the same
      // order, as the same logins.
      superuser(model, 'postgres', 'CREATE DATABASE bf OWNER doadmin;');
      ok(
        model,
        login('doadmin'),
        'bf',
        readFileSync(join(fixtureDirectory, '01-as-doadmin.sql'), 'utf8'),
      );
      ok(
        model,
        login('migrator'),
        'bf',
        readFileSync(join(fixtureDirectory, '02-as-migrator.sql'), 'utf8'),
      );
      ok(
        model,
        login('doadmin'),
        'bf',
        readFileSync(join(fixtureDirectory, '03-as-doadmin-monitor.sql'), 'utf8'),
      );
      afterOldFiles = snapshot(model, 'bf');
    });

    it('starts from the state of the live database: migrator owns bf, has its default privileges and a search_path', () => {
      assert.match(afterOldFiles, /^db \| migrator \|/m);
      assert.match(afterOldFiles, /^schema app \| migrator \|/m);
      assert.match(afterOldFiles, /^defacl app r \| migrator \|/m);
      assert.match(afterOldFiles, /^setting migrator \|/m);
      assert.match(
        superuser(model, 'bf', `select datacl from pg_database where datname = 'bf'`),
        /migrator=CTc\/migrator/,
      );
    });

    it('runs twice and the second run changes nothing: attributes, memberships, owners, ACL, default privileges', () => {
      const first = bootstrap(model, 'bf');
      assert.equal(first.status, 0, first.out);
      const afterFirst = snapshot(model, 'bf');
      const second = bootstrap(model, 'bf');
      assert.equal(second.status, 0, second.out);
      assert.equal(snapshot(model, 'bf'), afterFirst);
      assertNoSecrets(model, first);
      assertNoSecrets(model, second);
    });

    it('renames the old roles, hands bf and app to bf, and removes what the old files left on migrator', () => {
      const state = snapshot(model, 'bf');
      assert.match(state, /^db \| bf \|/m);
      assert.match(state, /^schema app \| bf \|/m);
      assert.match(state, /^schema migrations \| bf \| bf=UC\/bf$/m);
      assert.doesNotMatch(state, /(?<!\w)migrator=/);
      assert.doesNotMatch(state, /^defacl .*bf_migrator/m);
      assert.doesNotMatch(state, /^setting /m);
      assert.equal(
        superuser(
          model,
          'bf',
          `select count(*) from pg_roles where rolname in ('migrator', 'app', 'monitor')`,
        ),
        '0',
      );
    });

    it('ends the same as a clean database of the same cluster', () => {
      const first = bootstrap(model, 'bf_test');
      assert.equal(first.status, 0, first.out);
      assert.equal(bootstrap(model, 'bf_test').status, 0);
      assert.equal(snapshot(model, 'bf_test'), snapshot(model, 'bf'));
    });

    it('gives the roles of ADR-091 item 1 and no more', () => {
      const state = lines(snapshot(model, 'bf'));
      assert.ok(state.includes('role bf |  | -1'), 'bf is NOLOGIN with no attribute');
      assert.ok(state.includes('role bf_migrator | login,replication | -1'));
      assert.ok(state.includes('role bf_backend | login | -1'));
      assert.ok(state.includes('role bf_debezium | login,replication | -1'));
      assert.ok(state.includes('role bf_monitor | login | -1'));
      assert.ok(!state.some((line) => /SUPERUSER|CREATEROLE|CREATEDB|BYPASSRLS/.test(line)));
      // bf_migrator acts as bf by SET ROLE only; so does the admin login (ADR-094 item 9).
      assert.ok(state.includes('member bf<-bf_migrator | set | doadmin'));
      assert.ok(state.includes('member bf<-doadmin | set | doadmin'));
      assert.ok(!state.some((line) => /^member bf<-.*inherit/.test(line)));
    });

    it('lets each login in with the password the run set, the second run included, and not with the old one', () => {
      assert.ok(logsIn(model, 'bf_migrator', MIGRATOR_PASSWORD, 'bf'));
      assert.ok(logsIn(model, 'bf_backend', BACKEND_PASSWORD, 'bf'));
      assert.ok(logsIn(model, 'bf_debezium', DEBEZIUM_PASSWORD, 'bf'));
      assert.ok(
        !logsIn(model, 'bf_migrator', LOCAL, 'bf'),
        'the old password of migrator still works',
      );
      assert.ok(!logsIn(model, 'bf_backend', LOCAL, 'bf'), 'the old password of app still works');
      assert.ok(!logsIn(model, 'bf_backend', MIGRATOR_PASSWORD, 'bf'));
      assert.ok(
        logsIn(model, 'doadmin', LOCAL, 'bf'),
        'the admin login cannot connect to bf after the owner change',
      );
    });

    it('sets the password again on every run: a rotated one replaces the old one', () => {
      const rotated = 'rotated_pw_1';
      const run = bootstrap(model, 'bf', { BOOTSTRAP_PASSWORD_BF_BACKEND: rotated });
      assert.equal(run.status, 0, run.out);
      assert.ok(logsIn(model, 'bf_backend', rotated, 'bf'));
      assert.ok(!logsIn(model, 'bf_backend', BACKEND_PASSWORD, 'bf'));
      assert.equal(bootstrap(model, 'bf').status, 0);
      assert.ok(logsIn(model, 'bf_backend', BACKEND_PASSWORD, 'bf'));
    });

    it('lets bf_backend read and write what bf creates in app, with no grant per table, and never create', () => {
      // bf_migrator does DDL as bf: the start parameter role=bf (ADR-094 item 12), search_path as ADR-061 sets it.
      const migrator = { role: 'bf_migrator', password: MIGRATOR_PASSWORD };
      const asBf = ['PGOPTIONS=-c role=bf -c search_path=app'];
      ok(
        model,
        migrator,
        'bf',
        'CREATE TABLE IF NOT EXISTS notes (id bigserial PRIMARY KEY, body text);',
        asBf,
      );
      assert.equal(
        ok(model, migrator, 'bf', `select to_regclass('app.notes') is not null;`, asBf),
        't',
      );
      const backend = { role: 'bf_backend', password: BACKEND_PASSWORD };
      assert.equal(
        ok(
          model,
          backend,
          'bf',
          `SET search_path = app;
           INSERT INTO notes (body) VALUES ('a');
           UPDATE notes SET body = 'b' WHERE body = 'a';
           DELETE FROM notes WHERE body = 'b';
           SELECT count(*) FROM notes;`,
        ),
        '0',
      );
      for (const [statement, pattern] of [
        ['CREATE TABLE app.x (i int);', /permission denied for schema app/],
        ['CREATE TABLE public.x (i int);', /permission denied for schema public/],
        ['CREATE SCHEMA s;', /permission denied for database bf/],
        ['CREATE TEMP TABLE t (i int);', /permission denied to create temporary tables/],
      ] as const) {
        const result = psql(model, backend, 'bf', statement);
        assert.notEqual(result.status, 0, `bf_backend was allowed: ${statement}`);
        assert.match(result.out, pattern);
      }
      // bf_migrator holds nothing by itself: no CREATE in app, no table of its own without SET ROLE.
      const alone = psql(model, migrator, 'bf', 'CREATE TABLE app.y (i int);');
      assert.notEqual(alone.status, 0);
      assert.match(alone.out, /permission denied for schema app/);
    });

    it('keeps every other role out of bf', () => {
      superuser(model, 'postgres', `CREATE ROLE stranger LOGIN PASSWORD 'stranger_pw';`);
      const result = psql(model, { role: 'stranger', password: 'stranger_pw' }, 'bf', 'select 1;');
      assert.notEqual(result.status, 0);
      assert.match(result.out, /permission denied for database "?bf"?/);
    });
  });

  describe('a cluster that never had the old roles', () => {
    it('creates the roles itself and ends the same as the cluster that renamed them', () => {
      const first = bootstrap(fresh, 'bf');
      assert.equal(first.status, 0, first.out);
      const afterFirst = snapshot(fresh, 'bf');
      assert.equal(bootstrap(fresh, 'bf').status, 0);
      assert.equal(snapshot(fresh, 'bf'), afterFirst);
      assert.equal(afterFirst, snapshot(model, 'bf'));
      assert.ok(logsIn(fresh, 'bf_migrator', MIGRATOR_PASSWORD, 'bf'));
    });
  });

  describe('the refusals and the passwords, on a cluster with nothing of ours', () => {
    const noRoles = () =>
      superuser(
        bare,
        'bf',
        `select count(*) from pg_roles where rolname = 'bf' or rolname like 'bf\\_%'`,
      );

    it('refuses a login without CREATEROLE, REPLICATION or CREATEDB, naming what is missing, and changes nothing', () => {
      const logins = [
        ['no_createrole', 'CREATEDB REPLICATION', 'CREATEROLE'],
        ['no_replication', 'CREATEROLE CREATEDB', 'REPLICATION'],
        ['no_createdb', 'CREATEROLE REPLICATION', 'CREATEDB'],
      ] as const;
      for (const [name, attributes] of logins) {
        superuser(bare, 'postgres', `CREATE ROLE ${name} LOGIN ${attributes} PASSWORD '${LOCAL}';`);
      }
      for (const [name, , missing] of logins) {
        const run = bootstrap(bare, 'bf', { DB_ADMIN_USER: name });
        assert.equal(run.status, 1, run.out);
        assert.match(
          run.out,
          new RegExp(`01-guard-doadmin-rights\\.sql failed .*lacks ${missing}`),
        );
        assert.ok(!run.out.includes('02-roles.sql'));
      }
      assert.equal(noRoles(), '0');
    });

    it('refuses a login that may not rename the old roles', () => {
      superuser(
        bare,
        'postgres',
        `CREATE ROLE no_admin LOGIN CREATEROLE CREATEDB REPLICATION PASSWORD '${LOCAL}';
         CREATE ROLE migrator LOGIN PASSWORD 'x';`,
      );
      const run = bootstrap(bare, 'bf', { DB_ADMIN_USER: 'no_admin' });
      assert.equal(run.status, 1, run.out);
      assert.match(run.out, /no ADMIN option on the role migrator/);
      assert.equal(noRoles(), '0');
      superuser(bare, 'postgres', 'DROP ROLE migrator;');
    });

    it('refuses without the password of bf_backend or of bf_migrator, naming the variable, before it connects', () => {
      for (const variable of ['BOOTSTRAP_PASSWORD_BF_BACKEND', 'DB_PASSWORD']) {
        const run = bootstrap(bare, 'bf', { [variable]: undefined });
        assert.equal(run.status, 1, run.out);
        assert.match(run.out, new RegExp(`missing: ${variable}\\)`));
        assert.equal(noRoles(), '0');
        assertNoSecrets(bare, run);
      }
    });

    it('leaves bf_debezium without a password when there is none, says so in one line and does not fail', () => {
      for (const absent of [undefined, '']) {
        const run = bootstrap(bare, 'bf', { BOOTSTRAP_PASSWORD_BF_DEBEZIUM: absent });
        assert.equal(run.status, 0, run.out);
        const mentions = lines(run.out).filter(
          (line) => line.startsWith('bootstrap:') && line.includes('bf_debezium'),
        );
        assert.deepEqual(mentions, [
          'bootstrap: no password for the role bf_debezium (BOOTSTRAP_PASSWORD_BF_DEBEZIUM is empty); its password is not set',
        ]);
        assertNoSecrets(bare, run);
      }
      assert.equal(
        superuser(
          bare,
          'bf',
          `select rolcanlogin and rolreplication from pg_roles where rolname = 'bf_debezium'`,
        ),
        't',
      );
      assert.equal(
        superuser(
          bare,
          'bf',
          `select rolpassword is null from pg_authid where rolname = 'bf_debezium'`,
        ),
        't',
      );
      assert.ok(!logsIn(bare, 'bf_debezium', DEBEZIUM_PASSWORD, 'bf'));
      assert.ok(!logsIn(bare, 'bf_debezium', '', 'bf'));
      assert.ok(logsIn(bare, 'bf_backend', BACKEND_PASSWORD, 'bf'));
    });

    it('prints no password, no hash and no argument value on success', () => {
      const run = bootstrap(bare, 'bf');
      assert.equal(run.status, 0, run.out);
      assert.deepEqual(run.argv, [script]);
      assertNoSecrets(bare, run);
      assert.match(run.out, /passwords set for bf_migrator, bf_backend, bf_debezium/);
      assert.ok(logsIn(bare, 'bf_debezium', DEBEZIUM_PASSWORD, 'bf'));
    });

    it('gives bf_monitor the parts of pg_monitor the login may grant when pg_monitor itself is refused', () => {
      // As on DigitalOcean (docs/runbooks/bfdb-postgres.md): doadmin may grant pg_read_all_stats, not pg_monitor.
      superuser(bare, 'postgres', 'GRANT pg_read_all_stats TO doadmin WITH ADMIN OPTION;');
      const run = bootstrap(bare, 'bf');
      assert.equal(run.status, 0, run.out);
      assert.match(run.out, /notice: pg_monitor refused/);
      const held = superuser(
        bare,
        'bf',
        `select string_agg(r.rolname, ',' order by r.rolname) from pg_auth_members m
         join pg_roles r on r.oid = m.roleid where m.member = 'bf_monitor'::regrole;`,
      );
      assert.equal(held, 'pg_read_all_stats');
      assert.equal(bootstrap(bare, 'bf').status, 0);
    });

    it('on a failure while setting a password prints the role and the SQLSTATE only, and changes no password', () => {
      // doadmin loses the right to change bf_backend: the files before the passwords still pass (they change a role
      // only when it differs), the password step fails on the second role, and the first one must roll back with it.
      superuser(bare, 'bf', `REVOKE ADMIN OPTION FOR bf_backend FROM doadmin GRANTED BY postgres;`);
      const rotated = 'never_to_be_set_1';
      const run = bootstrap(bare, 'bf', {
        DB_PASSWORD: 'never_to_be_set_0',
        BOOTSTRAP_PASSWORD_BF_BACKEND: rotated,
      });
      assert.equal(run.status, 1, run.out);
      assert.match(
        run.out,
        /bootstrap: the password of the role bf_backend was not set \(SQLSTATE 42501\); no password was changed/,
      );
      assertNoSecrets(bare, run, [...ALL_SECRETS, rotated, 'never_to_be_set_0']);
      assert.ok(
        logsIn(bare, 'bf_migrator', MIGRATOR_PASSWORD, 'bf'),
        'the password of bf_migrator changed',
      );
      assert.ok(!logsIn(bare, 'bf_migrator', 'never_to_be_set_0', 'bf'));
      assert.ok(logsIn(bare, 'bf_backend', BACKEND_PASSWORD, 'bf'));
    });
  });
});
