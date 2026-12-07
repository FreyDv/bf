import { drizzle } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import type { DatabaseExecutor } from './database-executor.js';
import type { TransactionStorage } from './transaction-storage.js';

/**
 * The pool of one backend (ADR-018). The pool is created on first use, not at startup: a process without DB_* (the
 * unit tests of an AppModule, a frontend never) starts, and the cluster's migration Job fails first on a broken
 * secret anyway (ADR-019). `executor` is the open transaction inside a command, the pool outside one (a query,
 * APP-10).
 */
export class DatabaseConnection {
  private pool: pg.Pool | undefined;
  private db: DatabaseExecutor | undefined;

  constructor(
    private readonly createPool: () => pg.Pool,
    private readonly transactions: TransactionStorage,
  ) {}

  get root(): DatabaseExecutor {
    if (this.db === undefined) {
      this.pool = this.createPool();
      this.db = drizzle(this.pool);
    }
    return this.db;
  }

  get executor(): DatabaseExecutor {
    return this.transactions.current()?.tx ?? this.root;
  }

  async close(): Promise<void> {
    const pool = this.pool;
    this.pool = undefined;
    this.db = undefined;
    await pool?.end();
  }
}
