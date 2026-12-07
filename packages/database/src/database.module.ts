import { Global, Module, type OnModuleDestroy } from '@nestjs/common';
import { CLOCK, DOMAIN_EVENT_RECORDER, ID_GENERATOR, TRANSACTION_MANAGER } from '@bf/command-bus';
import type { Clock, IdGenerator, Logger } from '@bf/kernel';
import { LOGGER } from '@bf/logging';
import { DatabaseConnection } from './infrastructure/database-connection.js';
import { DrizzleTransactionManager } from './infrastructure/drizzle-transaction-manager.adapter.js';
import { OutboxRecorder } from './infrastructure/outbox-recorder.adapter.js';
import { createPool } from './infrastructure/pool.js';
import { TransactionStorage } from './infrastructure/transaction-storage.js';
import { DATABASE } from './database.tokens.js';

// A technical module (ADR-018, ADR-020), the shell package @bf/database: the pool of the backend's own database, the
// command transaction and the outbox. Global, so a business module injects DATABASE and the ports by token. The ports'
// tokens, the clock and the ids belong to @bf/command-bus; the logger to @bf/logging (ADR-016).
@Global()
@Module({
  providers: [
    TransactionStorage,
    {
      provide: DatabaseConnection,
      inject: [TransactionStorage, LOGGER],
      useFactory: (transactions: TransactionStorage, logger: Logger) =>
        new DatabaseConnection(() => createPool(process.env, logger), transactions),
    },
    {
      provide: OutboxRecorder,
      inject: [TransactionStorage, ID_GENERATOR, CLOCK],
      useFactory: (transactions: TransactionStorage, ids: IdGenerator, clock: Clock) =>
        new OutboxRecorder(transactions, ids, clock),
    },
    {
      provide: TRANSACTION_MANAGER,
      inject: [DatabaseConnection, TransactionStorage, OutboxRecorder],
      useFactory: (
        connection: DatabaseConnection,
        transactions: TransactionStorage,
        recorder: OutboxRecorder,
      ) => new DrizzleTransactionManager(connection, transactions, recorder),
    },
    { provide: DOMAIN_EVENT_RECORDER, useExisting: OutboxRecorder },
    {
      provide: DATABASE,
      inject: [DatabaseConnection],
      useFactory: (connection: DatabaseConnection) => connection.asDatabase(),
    },
  ],
  exports: [DATABASE, TRANSACTION_MANAGER, DOMAIN_EVENT_RECORDER],
})
export class DatabaseModule implements OnModuleDestroy {
  constructor(private readonly connection: DatabaseConnection) {}

  async onModuleDestroy(): Promise<void> {
    await this.connection.close();
  }
}
