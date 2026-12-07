import { drizzle } from 'drizzle-orm/node-postgres';
import type pg from 'pg';
import type { DatabaseExecutor } from './database-executor.js';
import type { TransactionStorage } from './transaction-storage.js';

/**
 * What a repository or a read adapter gets under the DATABASE token: only the executor - the open transaction inside a
 * command, the pool outside one (a query, APP-10). The pool itself is not on it, so no write escapes the command's
 * transaction.
 */
export interface Database {
  readonly executor: DatabaseExecutor;
}

/**
 * The pool of one backend (ADR-018), internal to this package. The pool is created on first use, not at startup: a
 * process without DB_* (the unit tests of an AppModule) starts, and the cluster's migration Job fails first on a broken
 * secret anyway (ADR-019). `root` is for the transaction manager only.
 */
export class DatabaseConnection implements Database {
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

  /** The narrow view the DATABASE token provides: the executor and nothing else. */
  asDatabase(): Database {
    const executor = (): DatabaseExecutor => this.executor;
    return Object.freeze({
      get executor() {
        return executor();
      },
    });
  }

  async close(): Promise<void> {
    const pool = this.pool;
    this.pool = undefined;
    this.db = undefined;
    await pool?.end();
  }
}
