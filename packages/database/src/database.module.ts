import { Global, Module, type OnModuleDestroy } from '@nestjs/common';
import pg from 'pg';
import { buildConnectionUrl, readDbConfig } from '@bf/db-utils';
import type { Clock, IdGenerator } from '@bf/kernel';
import { DatabaseConnection } from './infrastructure/database-connection.js';
import { DrizzleTransactionManager } from './infrastructure/drizzle-transaction-manager.adapter.js';
import { OutboxRecorder } from './infrastructure/outbox-recorder.adapter.js';
import { RandomIdGenerator } from './infrastructure/random-id-generator.adapter.js';
import { SystemClock } from './infrastructure/system-clock.adapter.js';
import { TransactionStorage } from './infrastructure/transaction-storage.js';
import {
  CLOCK,
  DATABASE,
  DOMAIN_EVENT_RECORDER,
  ID_GENERATOR,
  TRANSACTION_MANAGER,
} from './database.tokens.js';

// A technical module (ADR-018, ADR-020), the shell package @bf/database: the pool of the backend's own database, the
// command transaction and the outbox. Global, so a business module injects the ports by token and imports nothing.
@Global()
@Module({
  providers: [
    TransactionStorage,
    { provide: CLOCK, useClass: SystemClock },
    { provide: ID_GENERATOR, useClass: RandomIdGenerator },
    {
      provide: DatabaseConnection,
      inject: [TransactionStorage],
      useFactory: (transactions: TransactionStorage) =>
        new DatabaseConnection(
          () => new pg.Pool({ connectionString: buildConnectionUrl(readDbConfig(process.env)) }),
          transactions,
        ),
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
    { provide: DATABASE, useExisting: DatabaseConnection },
  ],
  exports: [DATABASE, TRANSACTION_MANAGER, DOMAIN_EVENT_RECORDER, CLOCK, ID_GENERATOR],
})
export class DatabaseModule implements OnModuleDestroy {
  constructor(private readonly connection: DatabaseConnection) {}

  async onModuleDestroy(): Promise<void> {
    await this.connection.close();
  }
}
