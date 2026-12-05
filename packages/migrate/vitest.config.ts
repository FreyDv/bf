import { defineConfig } from 'vitest/config';

// Unit tests only; the runner against a real Postgres is proved by scripts/check-migrations.test.ts (ADR-019 item 23).
export default defineConfig({
  test: {
    include: ['src/**/*.test.ts'],
    exclude: ['**/node_modules/**', '**/dist/**'],
  },
});
