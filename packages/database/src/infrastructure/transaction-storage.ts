import { AsyncLocalStorage } from 'node:async_hooks';
import type { CommandMetadata, DomainEvent } from '@bf/kernel';
import type { DatabaseExecutor } from './database-executor.js';

/** The state of one command's transaction (ADR-020 item 1, ENF-5): never a global, one store per `execute`. */
export interface TransactionStore {
  readonly tx: DatabaseExecutor;
  readonly metadata: CommandMetadata;
  readonly events: DomainEvent[];
  published: number;
  /** False after COMMIT or ROLLBACK: a continuation that outlives the command must not use a finished transaction. */
  open: boolean;
}

/** The AsyncLocalStorage the transaction manager opens and the connection and the recorder read. */
export class TransactionStorage {
  private readonly storage = new AsyncLocalStorage<TransactionStore>();

  /** The open transaction of this async context; a closed one is no transaction at all. */
  current(): TransactionStore | undefined {
    const store = this.storage.getStore();
    return store?.open === true ? store : undefined;
  }

  run<T>(store: TransactionStore, fn: () => Promise<T>): Promise<T> {
    return this.storage.run(store, fn);
  }
}
