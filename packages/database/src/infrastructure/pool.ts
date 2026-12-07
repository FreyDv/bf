import pg from 'pg';
import { buildConnectionUrl, readDbConfig } from '@bf/db-utils';
import type { Logger } from '@bf/kernel';

// Five per pod: both backends, their replicas, the migration Jobs, Debezium and the exporter share the cluster's
// max_connections=100 (ADR-018 item 7). Thirty seconds idle hands connections back when traffic drops.
export const POOL_LIMITS = { max: 5, idleTimeoutMillis: 30_000 } as const;

/**
 * The pool of the backend's own database (ADR-018 items 10-13). An idle client that loses its connection makes the pool
 * emit `error`; without a listener Node would end the process. The pool drops that client and opens another on demand,
 * so the error is logged and the process stays up (ADR-016).
 */
export function createPool(env: NodeJS.ProcessEnv, logger: Logger): pg.Pool {
  const pool = new pg.Pool({
    connectionString: buildConnectionUrl(readDbConfig(env)),
    ...POOL_LIMITS,
  });
  pool.on('error', (err) => {
    logger.error('an idle database client failed; the pool replaces it', {
      code: 'DATABASE.IDLE_CLIENT_FAILED',
      err,
    });
  });
  return pool;
}
