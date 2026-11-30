// The SCRAM-SHA-256 verifier of a Postgres password, computed here so that the database receives only the hash
// (ADR-091 item 4, ADR-094 item 6). PostgreSQL stores a string of this form as it is, and the server computes the same
// StoredKey and ServerKey from the salt and the iteration count when a client logs in (RFC 5802, RFC 7677).
//
// Run by Node directly (type stripping): only erasable TypeScript, `import type` for types, `.ts` in relative imports.
import { createHash, createHmac, pbkdf2, randomBytes } from 'node:crypto';
import { promisify } from 'node:util';

const pbkdf2Async = promisify(pbkdf2);

/** ADR-091 item 4: the iteration count of the verifier, the server default (`scram_iterations`). */
export const SCRAM_ITERATIONS = 4096;

const SALT_BYTES = 16;
const KEY_BYTES = 32;

const hmac = (key: Buffer, message: string): Buffer =>
  createHmac('sha256', key).update(message).digest();

/**
 * `SCRAM-SHA-256$<iterations>:<salt>$<StoredKey>:<ServerKey>`, all binary parts in base64. The salt is random per call
 * unless a test passes one, so two runs give two different verifiers for the same password: the idempotency of the
 * bootstrap is judged by the state of the database, not by the hash (ADR-094 item 5).
 *
 * The password is hashed as the bytes a driver sends (UTF-8, no SASLprep): `pg` sends them the same way, so a login
 * with the same string matches.
 */
export async function scramSha256Verifier(
  password: string,
  salt: Buffer = randomBytes(SALT_BYTES),
  iterations: number = SCRAM_ITERATIONS,
): Promise<string> {
  const salted = await pbkdf2Async(
    Buffer.from(password, 'utf8'),
    salt,
    iterations,
    KEY_BYTES,
    'sha256',
  );
  const storedKey = createHash('sha256').update(hmac(salted, 'Client Key')).digest();
  const serverKey = hmac(salted, 'Server Key');
  return `SCRAM-SHA-256$${iterations}:${salt.toString('base64')}$${storedKey.toString('base64')}:${serverKey.toString('base64')}`;
}
