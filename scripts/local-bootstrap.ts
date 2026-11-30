// The bootstrap of the local databases (ADR-091 item 5, ADR-094 item 11): after `docker compose up`, the same
// `pnpm db:bootstrap` that the Job runs on bfdb is run from the host against bf_dev and bf_test, as the admin login
// doadmin the init created. The values are the local dummies of compose.yaml (this machine and CI only, not secrets).
// `pnpm local:up` runs it; CI runs `pnpm local:up`.
//
//   node scripts/local-bootstrap.ts
import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');

// The same values as deploy/local/postgres/init and the e2e step of ci.yml.
export const LOCAL_PASSWORD = 'bf_local_only';
export const LOCAL_DATABASES = ['bf_dev', 'bf_test'] as const;

/** The environment of the bootstrap of one local database; `POSTGRES_PORT` moves the port as compose.yaml does. */
export function localEnvironment(
  database: string,
  inherited: Record<string, string | undefined> = process.env,
): Record<string, string> {
  return {
    DB_ADMIN_HOST: '127.0.0.1',
    DB_ADMIN_PORT: inherited['POSTGRES_PORT'] ?? '5432',
    DB_ADMIN_NAME: database,
    DB_ADMIN_SSL_MODE: 'disable',
    DB_ADMIN_USER: 'doadmin',
    DB_ADMIN_PASSWORD: LOCAL_PASSWORD,
    // bf_migrator takes DB_PASSWORD of the DB_* set, the other two roles their BOOTSTRAP_PASSWORD_*.
    DB_PASSWORD: LOCAL_PASSWORD,
    BOOTSTRAP_PASSWORD_BF_BACKEND: LOCAL_PASSWORD,
    BOOTSTRAP_PASSWORD_BF_DEBEZIUM: LOCAL_PASSWORD,
  };
}

if (import.meta.main) {
  for (const database of LOCAL_DATABASES) {
    console.log(`local-bootstrap: ${database}`);
    const run = spawnSync('pnpm', ['db:bootstrap'], {
      cwd: root,
      stdio: 'inherit',
      env: { ...process.env, ...localEnvironment(database) },
    });
    if (run.status !== 0) process.exit(run.status ?? 1);
  }
}
