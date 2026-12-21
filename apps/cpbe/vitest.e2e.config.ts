import { nestVitestE2e } from '@bf/config/vitest';

// The behavioural tests of cpbe (ADR-015 items 8, 18): the shared schema of cp_test, migrated before the run (item 19).
// DB_NAME is set here, so the run uses the test database of this product whatever the shell carries (mal_test in CI).
export default nestVitestE2e({
  test: {
    env: {
      DB_NAME: 'cp_test',
      LOG_LEVEL: 'silent',
      CPBE_AUTH0_HOOK_SECRET: 'test-only-hook-secret',
      AUTH0_DOMAIN: 'test.invalid',
      AUTH0_AUDIENCE: 'cpbe-test',
    },
  },
});
