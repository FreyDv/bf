import { nestVitest } from '@bf/config/vitest';

// The default level would print every record of every test; a test that reads records sets its own level.
// `scripts/**` is what the migration Job runs with node directly (ADR-092 item 4); its unit tests need no database
// (the config of @bf/config merges this list into its own src/**/*.test.ts).
export default nestVitest({
  test: { env: { LOG_LEVEL: 'silent' }, include: ['scripts/**/*.test.ts'] },
});
