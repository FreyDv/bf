import { nestVitestE2e } from '@bf/config/vitest';

// Against a real Postgres (ADR-015): DB_* names a test database (TST-3); each file creates its own schema with the
// outbox DDL of @bf/migrate, so nothing it writes outlives the run.
export default nestVitestE2e();
