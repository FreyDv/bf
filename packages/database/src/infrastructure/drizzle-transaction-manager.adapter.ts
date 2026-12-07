import type { CommandMetadata, Result, TransactionManager } from '@bf/kernel';
import type { DatabaseConnection } from './database-connection.js';
import type { OutboxRecorder } from './outbox-recorder.adapter.js';
import type { TransactionStorage, TransactionStore } from './transaction-storage.js';

/** Thrown inside the Drizzle callback so it rolls back; never leaves `execute`. */
class RollbackOnErr extends Error {}

/**
 * The TransactionManager of ADR-020 items 1-4: BEGIN; the work, which includes the in-process reactions the bus runs
 * (APP-13); the outbox rows; COMMIT - only on `ok`. An `err` result and an exception roll back and drop the buffer. A
 * command inside an open transaction is refused (APP-9). The store closes after COMMIT or ROLLBACK, so a late
 * continuation of the work sees no transaction.
 */
export class DrizzleTransactionManager implements TransactionManager {
  constructor(
    private readonly connection: DatabaseConnection,
    private readonly transactions: TransactionStorage,
    private readonly recorder: OutboxRecorder,
  ) {}

  async execute<T, E>(
    work: () => Promise<Result<T, E>>,
    metadata: CommandMetadata,
  ): Promise<Result<T, E>> {
    if (this.transactions.current() !== undefined) {
      throw new Error('APP-9: a command cannot run inside the transaction of another');
    }
    let result: Result<T, E> | undefined;
    let store: TransactionStore | undefined;
    try {
      await this.connection.root.transaction(async (tx) => {
        store = { tx, metadata, events: [], published: 0, open: true };
        result = await this.transactions.run(store, work);
        if (result.isErr()) throw new RollbackOnErr();
        await this.recorder.store(tx, store.events);
      });
    } catch (error) {
      if (error instanceof RollbackOnErr && result !== undefined) return result;
      throw error;
    } finally {
      if (store !== undefined) store.open = false;
    }
    return result!;
  }
}
