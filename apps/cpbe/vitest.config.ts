import { nestVitest } from '@bf/config/vitest';

// The default level would print every record of every test; a test that reads records sets its own level.
// The webhook secret is required at startup (specs/customer-access); a test value lets the AppModule test boot.
export default nestVitest({
  test: {
    env: {
      LOG_LEVEL: 'silent',
      CPBE_AUTH0_HOOK_SECRET: 'test-only-hook-secret',
      AUTH0_DOMAIN: 'test.invalid',
      AUTH0_AUDIENCE: 'cpbe-test',
    },
  },
});
