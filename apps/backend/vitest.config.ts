import { nestVitest } from '@bf/config/vitest';

// The default level would print every record of every test; a test that reads records sets its own level.
// `scripts/**` is the code the Job runs with node directly (ADR-094 item 1): its unit tests need no database; the ones
// that do are `scripts/db-bootstrap.test.ts` at the repository root (`pnpm db:bootstrap:test`).
export default nestVitest({
  test: { env: { LOG_LEVEL: 'silent' }, include: ['scripts/**/*.test.ts'] },
});
