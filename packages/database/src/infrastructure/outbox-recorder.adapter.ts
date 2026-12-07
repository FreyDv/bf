import { sql } from 'drizzle-orm';
import {
  oneStateMessagePerAggregate,
  toDomainEvent,
  type AggregateEvent,
  type Clock,
  type DomainEvent,
  type DomainEventRecorder,
  type IdGenerator,
} from '@bf/kernel';
import type { DatabaseExecutor } from './database-executor.js';
import type { TransactionStorage, TransactionStore } from './transaction-storage.js';

/**
 * The DomainEventRecorder of ADR-020 items 8-9: events are stamped and buffered in the command's transaction, and
 * written to the outbox `deo` before COMMIT (`store`), one state message per aggregate. The table is named without a
 * schema: the connection's search_path is DB_SCHEMA (`app`, ADR-018 item 10), where the platform migration created it.
 */
export class OutboxRecorder implements DomainEventRecorder {
  constructor(
    private readonly transactions: TransactionStorage,
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  record(events: readonly AggregateEvent[]): void {
    const store = this.requireStore();
    for (const event of events) {
      store.events.push(
        toDomainEvent(event, {
          eventId: this.ids.next(),
          occurredAt: this.clock.now(),
          correlationId: store.metadata.correlationId,
          causationId: store.metadata.commandId,
          userId: store.metadata.userId,
        }),
      );
    }
  }

  takeUnpublished(): readonly DomainEvent[] {
    const store = this.transactions.current();
    if (store === undefined) return [];
    const events = store.events.slice(store.published);
    store.published = store.events.length;
    return events;
  }

  /** Writes the buffer in order; called by the transaction manager inside the transaction (ADR-020 item 3). */
  async store(tx: DatabaseExecutor, events: readonly DomainEvent[]): Promise<void> {
    for (const event of oneStateMessagePerAggregate(events)) {
      await tx.execute(sql`
        insert into deo (event_id, aggregate_type, aggregate_id, subject, version, schema_version, payload,
                         occurred_at, correlation_id, causation_id, user_id)
        values (${event.eventId}, ${event.aggregateType}, ${event.aggregateId}, ${event.subject}, ${event.version},
                ${event.schemaVersion}, ${JSON.stringify(event.payload)}::jsonb, ${event.occurredAt.toISOString()},
                ${event.correlationId}, ${event.causationId}, ${event.userId})
      `);
    }
  }

  private requireStore(): TransactionStore {
    const store = this.transactions.current();
    if (store === undefined)
      throw new Error('events are recorded only inside a transaction (ADR-020)');
    return store;
  }
}
