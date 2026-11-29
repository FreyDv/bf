import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  applyFile,
  BootstrapError,
  errorCode,
  findBootstrapDirectory,
  main,
  PASSWORD_SPECS,
  readBootstrapFiles,
  readBootstrapSettings,
  runBootstrap,
  setPasswords,
} from './bootstrap.ts';
import type { BootstrapClient } from './bootstrap.ts';

const env = {
  DB_ADMIN_HOST: '127.0.0.1',
  DB_ADMIN_PORT: '5432',
  DB_ADMIN_NAME: 'bf_test',
  DB_ADMIN_SSL_MODE: 'disable',
  DB_ADMIN_USER: 'doadmin',
  DB_ADMIN_PASSWORD: 'admin-secret-1',
  DB_PASSWORD: 'migrator-secret-2',
  BOOTSTRAP_PASSWORD_BF_BACKEND: 'backend-secret-3',
  BOOTSTRAP_PASSWORD_BF_DEBEZIUM: 'debezium-secret-4',
};
const SECRETS = ['admin-secret-1', 'migrator-secret-2', 'backend-secret-3', 'debezium-secret-4'];

type Call = { text: string; values?: unknown[] };

/** A connection that records what it is asked and fails the statements `failOn` matches. */
function fakeClient(failOn?: (call: Call) => Error | undefined) {
  const calls: Call[] = [];
  const client: BootstrapClient = {
    query(text, values) {
      const call: Call = values === undefined ? { text } : { text, values };
      calls.push(call);
      const failure = failOn?.(call);
      return failure === undefined ? Promise.resolve({}) : Promise.reject(failure);
    },
  };
  return { client, calls };
}

const failure = (message: string, code: string) => Object.assign(new Error(message), { code });

describe('readBootstrapSettings', () => {
  it('reads the admin login and the three passwords', () => {
    const settings = readBootstrapSettings(env);
    expect(settings.admin).toMatchObject({ user: 'doadmin', name: 'bf_test', port: 5432 });
    expect(settings.passwords).toEqual([
      { role: 'bf_migrator', password: 'migrator-secret-2' },
      { role: 'bf_backend', password: 'backend-secret-3' },
      { role: 'bf_debezium', password: 'debezium-secret-4' },
    ]);
    expect(settings.withoutPassword).toEqual([]);
  });

  it('takes the password of bf_migrator from DB_PASSWORD and the others from BOOTSTRAP_PASSWORD_*', () => {
    expect(PASSWORD_SPECS.map(({ role, variable }) => [role, variable])).toEqual([
      ['bf_migrator', 'DB_PASSWORD'],
      ['bf_backend', 'BOOTSTRAP_PASSWORD_BF_BACKEND'],
      ['bf_debezium', 'BOOTSTRAP_PASSWORD_BF_DEBEZIUM'],
    ]);
  });

  it.each([undefined, ''])('leaves bf_debezium without a password when it is %j', (value) => {
    const settings = readBootstrapSettings({ ...env, BOOTSTRAP_PASSWORD_BF_DEBEZIUM: value });
    expect(settings.passwords.map(({ role }) => role)).toEqual(['bf_migrator', 'bf_backend']);
    expect(settings.withoutPassword).toEqual([
      { role: 'bf_debezium', variable: 'BOOTSTRAP_PASSWORD_BF_DEBEZIUM' },
    ]);
  });

  it.each(['DB_PASSWORD', 'BOOTSTRAP_PASSWORD_BF_BACKEND'])('refuses without %s', (variable) => {
    expect(() => readBootstrapSettings({ ...env, [variable]: undefined })).toThrow(
      new RegExp(`missing: ${variable}\\)`),
    );
  });

  it('reports every missing and invalid name at once, and no value', () => {
    let message = '';
    try {
      readBootstrapSettings({
        DB_ADMIN_PORT: 'nope',
        DB_ADMIN_PASSWORD: 'admin-secret-1',
        DB_PASSWORD: 'migrator-secret-2',
      });
    } catch (error) {
      message = (error as BootstrapError).message;
    }
    expect(message).toContain('DB_ADMIN_HOST');
    expect(message).toContain('invalid: DB_ADMIN_PORT');
    expect(message).toContain('BOOTSTRAP_PASSWORD_BF_BACKEND');
    expect(message).not.toContain('BOOTSTRAP_PASSWORD_BF_DEBEZIUM');
    for (const secret of SECRETS) expect(message).not.toContain(secret);
  });
});

describe('the files of database/bootstrap', () => {
  it('finds the directory of this repository, and reads the files in name order', () => {
    const files = readBootstrapFiles(findBootstrapDirectory());
    expect(files.map(({ name }) => name)).toEqual([...files.map(({ name }) => name)].sort());
    expect(files[0]?.name).toBe('01-guard-doadmin-rights.sql');
    expect(files.length).toBeGreaterThanOrEqual(4);
  });

  it('holds no password: no file sets a PASSWORD or carries a hash', () => {
    for (const { name, sql } of readBootstrapFiles(findBootstrapDirectory())) {
      expect(sql, name).not.toMatch(/SCRAM-SHA-256/);
      expect(sql, name).not.toMatch(/\bPASSWORD\s+'/i);
    }
  });

  it('walks up to the nearest database/bootstrap, as in the image where it sits next to scripts/', () => {
    const root = mkdtempSync(join(tmpdir(), 'bootstrap-dir-'));
    mkdirSync(join(root, 'database', 'bootstrap'), { recursive: true });
    mkdirSync(join(root, 'scripts', 'db'), { recursive: true });
    writeFileSync(join(root, 'database', 'bootstrap', '01-a.sql'), 'select 1;');
    writeFileSync(join(root, 'database', 'bootstrap', 'notes.txt'), 'not a bootstrap file');
    const directory = findBootstrapDirectory(join(root, 'scripts', 'db'));
    expect(readBootstrapFiles(directory)).toEqual([{ name: '01-a.sql', sql: 'select 1;' }]);
  });

  it('refuses a directory with no NN-*.sql file', () => {
    const root = mkdtempSync(join(tmpdir(), 'bootstrap-empty-'));
    expect(() => readBootstrapFiles(root)).toThrow(BootstrapError);
  });
});

describe('applyFile', () => {
  it('runs the file between BEGIN and COMMIT', async () => {
    const { client, calls } = fakeClient();
    await applyFile(client, { name: '01-a.sql', sql: 'select 1;' });
    expect(calls.map(({ text }) => text)).toEqual(['BEGIN', 'select 1;', 'COMMIT']);
  });

  it('rolls back and names the file and the SQLSTATE when the file fails', async () => {
    const { client, calls } = fakeClient(({ text }) =>
      text === 'select 1;'
        ? failure('bootstrap: the login lacks CREATEROLE\nCONTEXT: x', '42501')
        : undefined,
    );
    await expect(applyFile(client, { name: '01-a.sql', sql: 'select 1;' })).rejects.toThrow(
      'bootstrap: 01-a.sql failed (SQLSTATE 42501): bootstrap: the login lacks CREATEROLE',
    );
    expect(calls.map(({ text }) => text)).toEqual(['BEGIN', 'select 1;', 'ROLLBACK']);
  });
});

describe('setPasswords', () => {
  it('sends the hash as a bind parameter of set_config, never inside a statement', async () => {
    const { client, calls } = fakeClient();
    await setPasswords(client, [
      { role: 'bf_migrator', password: 'migrator-secret-2' },
      { role: 'bf_backend', password: 'backend-secret-3' },
    ]);
    expect(calls[0]?.text).toBe('BEGIN');
    expect(calls.at(-1)?.text).toBe('COMMIT');
    const bound = calls.filter(({ values }) => values !== undefined);
    expect(bound).toHaveLength(2);
    for (const [index, role] of ['bf_migrator', 'bf_backend'].entries()) {
      const values = bound[index]?.values ?? [];
      expect(values[0]).toBe(role);
      expect(values[1]).toMatch(
        /^SCRAM-SHA-256\$4096:[A-Za-z0-9+/=]+\$[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/,
      );
      expect(bound[index]?.text).toMatch(/set_config\('bf\.password_hash', \$2, true\)/);
    }
    const text = calls.map((call) => call.text).join('\n');
    for (const secret of SECRETS) expect(text).not.toContain(secret);
    expect(text).not.toContain('SCRAM-SHA-256$');
    expect(text).toContain("format('ALTER ROLE %I PASSWORD %L'");
  });

  it('on a failure rolls back and prints the role and the SQLSTATE only, nothing of the error text', async () => {
    const password = 'migrator-secret-2';
    const { client, calls } = fakeClient(({ text }) =>
      text.startsWith('DO $$')
        ? failure(
            `ALTER ROLE "bf_backend" PASSWORD 'SCRAM-SHA-256$4096:abc$def:ghi' ${password}`,
            '42501',
          )
        : undefined,
    );
    let message = '';
    try {
      await setPasswords(client, [{ role: 'bf_backend', password }]);
    } catch (error) {
      message = (error as BootstrapError).message;
    }
    expect(message).toBe(
      'bootstrap: the password of the role bf_backend was not set (SQLSTATE 42501); no password was changed',
    );
    expect(calls.at(-1)?.text).toBe('ROLLBACK');
  });

  it('re-raises a failure of the statement without the statement, keeping its SQLSTATE', async () => {
    const { client, calls } = fakeClient();
    await setPasswords(client, [{ role: 'bf_backend', password: 'x' }]);
    const block = calls.find(({ text }) => text.startsWith('DO $$'))?.text ?? '';
    expect(block).toContain('EXCEPTION WHEN OTHERS');
    expect(block).toContain('USING ERRCODE = SQLSTATE');
    expect(block).not.toContain('SQLERRM');
  });
});

describe('errorCode', () => {
  it.each([
    [{ code: '28P01' }, '28P01'],
    [{ code: 'ECONNREFUSED' }, 'ECONNREFUSED'],
    [{ code: 'has a space and a secret' }, 'unknown'],
    [new Error('no code'), 'unknown'],
    [null, 'unknown'],
  ])('reads %j as %s', (error, expected) => {
    expect(errorCode(error)).toBe(expected);
  });
});

describe('runBootstrap', () => {
  it('applies the files in order, then the passwords, and says which role has none', async () => {
    const { client, calls } = fakeClient();
    const lines: string[] = [];
    await runBootstrap({
      client,
      files: [
        { name: '01-a.sql', sql: 'select 1;' },
        { name: '02-b.sql', sql: 'select 2;' },
      ],
      settings: {
        passwords: [{ role: 'bf_migrator', password: 'migrator-secret-2' }],
        withoutPassword: [{ role: 'bf_debezium', variable: 'BOOTSTRAP_PASSWORD_BF_DEBEZIUM' }],
      },
      log: (line) => lines.push(line),
    });
    const texts = calls.map(({ text }) => text);
    expect(texts.indexOf('select 1;')).toBeLessThan(texts.indexOf('select 2;'));
    expect(texts.indexOf('select 2;')).toBeLessThan(
      texts.findIndex((text) => text.startsWith('DO $$')),
    );
    expect(lines).toEqual([
      'bootstrap: 01-a.sql applied',
      'bootstrap: 02-b.sql applied',
      'bootstrap: no password for the role bf_debezium (BOOTSTRAP_PASSWORD_BF_DEBEZIUM is empty); its password is not set',
      'bootstrap: passwords set for bf_migrator',
    ]);
  });

  it('stops at the first failing file: no later file and no password runs', async () => {
    const { client, calls } = fakeClient(({ text }) =>
      text === 'select 1;' ? failure('boom', '42501') : undefined,
    );
    await expect(
      runBootstrap({
        client,
        files: [
          { name: '01-a.sql', sql: 'select 1;' },
          { name: '02-b.sql', sql: 'select 2;' },
        ],
        settings: { passwords: [{ role: 'bf_migrator', password: 'x' }], withoutPassword: [] },
        log: () => undefined,
      }),
    ).rejects.toThrow(/01-a\.sql failed/);
    expect(calls.map(({ text }) => text)).not.toContain('select 2;');
    expect(calls.some(({ values }) => values !== undefined)).toBe(false);
  });
});

describe('main', () => {
  it('refuses with names only and exit code 1 when the settings are incomplete, before any connection', async () => {
    const out: string[] = [];
    const err: string[] = [];
    const code = await main(
      { DB_ADMIN_PASSWORD: 'admin-secret-1', DB_PASSWORD: 'migrator-secret-2' },
      (line) => out.push(line),
      (line) => err.push(line),
    );
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toHaveLength(1);
    expect(err[0]).toContain('DB_ADMIN_HOST');
    expect(err[0]).toContain('BOOTSTRAP_PASSWORD_BF_BACKEND');
    for (const secret of SECRETS) expect(err[0]).not.toContain(secret);
  });

  it('reports a refused connection by the error code, not by the text of the error', async () => {
    const out: string[] = [];
    const err: string[] = [];
    // Port 1 on the loopback: nothing listens there, so the connection is refused.
    const code = await main(
      { ...env, DB_ADMIN_PORT: '1' },
      (line) => out.push(line),
      (line) => err.push(line),
    );
    expect(code).toBe(1);
    expect(err).toEqual([
      'bootstrap: cannot connect as doadmin to 127.0.0.1:1/bf_test (ECONNREFUSED)',
    ]);
    for (const secret of SECRETS) expect(err.join('\n')).not.toContain(secret);
  });
});
