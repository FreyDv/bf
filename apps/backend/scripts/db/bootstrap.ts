// The bootstrap of the database (ADR-091 item 3, ADR-094): the roles, the owner, the schemas and the passwords, run as
// the admin login (doadmin) on every deploy, before the migrations run as bf_migrator. The files
// database/bootstrap/NN-*.sql each run in one transaction; the last step, here in code, sets the passwords of the roles
// that log in, in one transaction (ADR-094 item 6).
//
//   node scripts/db/bootstrap.ts          (pnpm db:bootstrap)
//
// The admin login: DB_ADMIN_HOST, DB_ADMIN_PORT, DB_ADMIN_NAME, DB_ADMIN_SSL_MODE, DB_ADMIN_USER, DB_ADMIN_PASSWORD and
// the optional DB_ADMIN_SSL_CA_FILE (@bf/db-utils, ADR-094 item 7). The passwords of the roles: DB_PASSWORD for
// bf_migrator, BOOTSTRAP_PASSWORD_BF_BACKEND for bf_backend, BOOTSTRAP_PASSWORD_BF_DEBEZIUM for bf_debezium. Nothing
// here prints a password or its hash, and no error carries a statement: only a role name and a SQLSTATE.
//
// Run by Node directly (type stripping): only erasable TypeScript, `import type` for types, `.ts` in relative imports.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import pg from 'pg';
import { buildConnectionUrl, DbConfigError, readDbConfig } from '@bf/db-utils';
import type { DbConnectionConfig, Env } from '@bf/db-utils';
import { scramSha256Verifier } from './scram.ts';

/** A failure with a message that is safe to print: names of variables, roles and files, never a value. */
export class BootstrapError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BootstrapError';
  }
}

interface PasswordSpec {
  role: string;
  variable: string;
  /** A role without a password cannot log in; only bf_debezium may be left without one until CDC-2 (ADR-094 item 4). */
  required: boolean;
}

export const PASSWORD_SPECS: readonly PasswordSpec[] = [
  { role: 'bf_migrator', variable: 'DB_PASSWORD', required: true },
  { role: 'bf_backend', variable: 'BOOTSTRAP_PASSWORD_BF_BACKEND', required: true },
  { role: 'bf_debezium', variable: 'BOOTSTRAP_PASSWORD_BF_DEBEZIUM', required: false },
];

export interface BootstrapSettings {
  admin: DbConnectionConfig;
  /** Roles with the password to set, in the order of PASSWORD_SPECS. */
  passwords: readonly { role: string; password: string }[];
  /** Roles whose optional password is absent. */
  withoutPassword: readonly { role: string; variable: string }[];
}

/**
 * Reads the admin login and the passwords. Every missing or invalid name is reported at once, and no value is.
 * Throws BootstrapError before anything touches the database.
 */
export function readBootstrapSettings(env: Env): BootstrapSettings {
  const missing: string[] = [];
  const invalid: string[] = [];
  let admin: DbConnectionConfig | undefined;
  try {
    admin = readDbConfig(env, { prefix: 'DB_ADMIN', schema: false });
  } catch (error) {
    if (!(error instanceof DbConfigError)) throw error;
    missing.push(...error.missing);
    invalid.push(...error.invalid);
  }

  const passwords: { role: string; password: string }[] = [];
  const withoutPassword: { role: string; variable: string }[] = [];
  for (const spec of PASSWORD_SPECS) {
    const value = env[spec.variable];
    if (value !== undefined && value !== '') passwords.push({ role: spec.role, password: value });
    else if (spec.required) missing.push(spec.variable);
    else withoutPassword.push({ role: spec.role, variable: spec.variable });
  }

  if (missing.length > 0 || invalid.length > 0 || admin === undefined) {
    const problems = [
      ...(missing.length > 0 ? [`missing: ${missing.join(', ')}`] : []),
      ...(invalid.length > 0 ? [`invalid: ${invalid.join(', ')}`] : []),
    ];
    throw new BootstrapError(`bootstrap: the settings are incomplete (${problems.join('; ')})`);
  }
  return { admin, passwords, withoutPassword };
}

/** The directory `database/bootstrap` nearest above this file: the repository in development, `/app` in the image. */
export function findBootstrapDirectory(from: string = import.meta.dirname): string {
  for (let directory = from; ; directory = dirname(directory)) {
    const candidate = join(directory, 'database', 'bootstrap');
    if (existsSync(candidate)) return candidate;
    if (dirname(directory) === directory) {
      throw new BootstrapError('bootstrap: no database/bootstrap directory above this script');
    }
  }
}

export interface BootstrapFile {
  name: string;
  sql: string;
}

const FILE_NAME = /^\d{2}-[a-z0-9-]+\.sql$/;

/** The files `NN-name.sql` of the directory, in name order. */
export function readBootstrapFiles(directory: string): BootstrapFile[] {
  const names = readdirSync(directory)
    .filter((name) => FILE_NAME.test(name))
    .sort();
  if (names.length === 0) throw new BootstrapError(`bootstrap: no NN-*.sql file in ${directory}`);
  return names.map((name) => ({ name, sql: readFileSync(join(directory, name), 'utf8') }));
}

/** What a failed statement leaves for the output: the SQLSTATE, or the error code of a connection (`ECONNREFUSED`). */
export function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code;
  return typeof code === 'string' && /^[A-Za-z0-9_]{1,40}$/.test(code) ? code : 'unknown';
}

/** The one thing the steps need from a connection; `pg.Client` has it. */
export interface BootstrapClient {
  query(text: string, values?: unknown[]): Promise<unknown>;
}

// The statement is constant; the role and the hash come in as settings of the transaction (`set_config` with a bind
// parameter), and the command is built in the database. A failure is re-raised without the query: the error context
// of a failed EXECUTE would carry the statement, hash included, to the client and to the server log.
const SET_PASSWORD = `DO $$
BEGIN
  EXECUTE format('ALTER ROLE %I PASSWORD %L', current_setting('bf.password_role'), current_setting('bf.password_hash'));
EXCEPTION WHEN OTHERS THEN
  RAISE EXCEPTION 'the password of the role % was not set', current_setting('bf.password_role') USING ERRCODE = SQLSTATE;
END
$$`;

/** One file in one transaction. A failure carries the file, the SQLSTATE and the server's message; the files hold no secret. */
export async function applyFile(client: BootstrapClient, file: BootstrapFile): Promise<void> {
  try {
    await client.query('BEGIN');
    await client.query(file.sql);
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    const message = error instanceof Error ? error.message.split('\n')[0] : 'failed';
    throw new BootstrapError(
      `bootstrap: ${file.name} failed (SQLSTATE ${errorCode(error)}): ${message}`,
    );
  }
}

/**
 * ADR-094 item 6: the passwords of all roles in one transaction, the last step. The hash is computed here and goes to
 * the server as a bind parameter. A failure names the role and the SQLSTATE and nothing else.
 */
export async function setPasswords(
  client: BootstrapClient,
  passwords: readonly { role: string; password: string }[],
): Promise<void> {
  let current = '';
  try {
    await client.query('BEGIN');
    for (const { role, password } of passwords) {
      current = role;
      const verifier = await scramSha256Verifier(password);
      await client.query(
        `SELECT set_config('bf.password_role', $1, true), set_config('bf.password_hash', $2, true)`,
        [role, verifier],
      );
      await client.query(SET_PASSWORD);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw new BootstrapError(
      `bootstrap: the password of the role ${current || '(none yet)'} was not set (SQLSTATE ${errorCode(error)}); no password was changed`,
    );
  }
}

export interface BootstrapRun {
  client: BootstrapClient;
  files: readonly BootstrapFile[];
  settings: Pick<BootstrapSettings, 'passwords' | 'withoutPassword'>;
  log: (line: string) => void;
}

/** The files in order, then the passwords. A failure stops the run: the migrations after it must not start. */
export async function runBootstrap({ client, files, settings, log }: BootstrapRun): Promise<void> {
  for (const file of files) {
    await applyFile(client, file);
    log(`bootstrap: ${file.name} applied`);
  }
  for (const { role, variable } of settings.withoutPassword) {
    log(
      `bootstrap: no password for the role ${role} (${variable} is empty); its password is not set`,
    );
  }
  await setPasswords(client, settings.passwords);
  log(`bootstrap: passwords set for ${settings.passwords.map(({ role }) => role).join(', ')}`);
}

/** Exit code: 0 done, 1 refused or failed. Prints to `log` and `logError`, never a password or a hash. */
export async function main(
  env: Env = process.env,
  log: (line: string) => void = console.log,
  logError: (line: string) => void = console.error,
): Promise<number> {
  let settings: BootstrapSettings;
  let files: BootstrapFile[];
  try {
    settings = readBootstrapSettings(env);
    files = readBootstrapFiles(findBootstrapDirectory());
  } catch (error) {
    if (!(error instanceof BootstrapError)) throw error;
    logError(error.message);
    return 1;
  }

  const client = new pg.Client({
    connectionString: buildConnectionUrl(settings.admin),
    application_name: 'bf-bootstrap',
    connectionTimeoutMillis: 30_000,
  });
  // A dropped connection rejects the running query; the event itself must not end the process with a stack.
  client.on('error', () => undefined);
  client.on('notice', (notice) => {
    if (typeof notice.message === 'string' && !/already exists, skipping/.test(notice.message)) {
      log(`  notice: ${notice.message}`);
    }
  });
  try {
    try {
      await client.connect();
    } catch (error) {
      throw new BootstrapError(
        `bootstrap: cannot connect as ${settings.admin.user} to ${settings.admin.host}:${settings.admin.port}/${settings.admin.name} (${errorCode(error)})`,
      );
    }
    await runBootstrap({ client, files, settings, log });
    return 0;
  } catch (error) {
    if (!(error instanceof BootstrapError)) throw error;
    logError(error.message);
    return 1;
  } finally {
    await client.end().catch(() => undefined);
  }
}

if (import.meta.main) {
  process.exitCode = await main();
}
