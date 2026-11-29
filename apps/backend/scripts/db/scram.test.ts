import { createHash, createHmac, pbkdf2Sync } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { SCRAM_ITERATIONS, scramSha256Verifier } from './scram.ts';

const VERIFIER =
  /^SCRAM-SHA-256\$(\d+):([A-Za-z0-9+/]+={0,2})\$([A-Za-z0-9+/]+={0,2}):([A-Za-z0-9+/]+={0,2})$/;

const keys = (password: string | Buffer, salt: Buffer) => {
  const salted = pbkdf2Sync(password, salt, 4096, 32, 'sha256');
  const clientKey = createHmac('sha256', salted).update('Client Key').digest();
  return {
    stored: createHash('sha256').update(clientKey).digest('base64'),
    server: createHmac('sha256', salted).update('Server Key').digest('base64'),
  };
};

describe('scramSha256Verifier', () => {
  it('has the form PostgreSQL stores: iterations, salt, StoredKey and ServerKey in base64', async () => {
    const match = VERIFIER.exec(await scramSha256Verifier('a password'));
    expect(match).not.toBeNull();
    expect(Number(match?.[1])).toBe(4096);
    expect(SCRAM_ITERATIONS).toBe(4096);
    expect(Buffer.from(match?.[2] ?? '', 'base64')).toHaveLength(16);
    expect(Buffer.from(match?.[3] ?? '', 'base64')).toHaveLength(32);
    expect(Buffer.from(match?.[4] ?? '', 'base64')).toHaveLength(32);
  });

  it('computes StoredKey and ServerKey as RFC 5802 defines them, from the given salt', async () => {
    const salt = Buffer.from('W22ZaJ0SNY7soEsUEjb6gQ==', 'base64');
    const { stored, server } = keys('pencil', salt);
    expect(await scramSha256Verifier('pencil', salt)).toBe(
      `SCRAM-SHA-256$4096:W22ZaJ0SNY7soEsUEjb6gQ==$${stored}:${server}`,
    );
  });

  it('uses a random salt: two verifiers of one password differ, and neither contains the password', async () => {
    const first = await scramSha256Verifier('same password');
    const second = await scramSha256Verifier('same password');
    expect(first).not.toBe(second);
    expect(first).not.toContain('same password');
  });

  it('gives another verifier for another password with the same salt', async () => {
    const salt = Buffer.alloc(16, 1);
    expect(await scramSha256Verifier('one', salt)).not.toBe(await scramSha256Verifier('two', salt));
  });

  it('hashes the UTF-8 bytes of the password, the way a driver sends them', async () => {
    const salt = Buffer.alloc(16, 2);
    const { stored, server } = keys(Buffer.from('päss', 'utf8'), salt);
    expect(await scramSha256Verifier('päss', salt)).toBe(
      `SCRAM-SHA-256$4096:${salt.toString('base64')}$${stored}:${server}`,
    );
  });
});
