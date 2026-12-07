import type { Clock } from '../clock.port.js';
import type { CommandMetadata } from '../command.js';
import type { DomainEventRecorder } from '../domain-event-recorder.port.js';
import {
  oneStateMessagePerAggregate,
  toDomainEvent,
  type AggregateEvent,
  type DomainEvent,
} from '../domain-event.js';
import type { IdGenerator } from '../id-generator.port.js';
import type { Result } from '../result.js';
import type { TransactionManager } from '../transaction-manager.port.js';

/**
 * The in-memory double of the DomainEventRecorder port (TST-5). It records only inside a transaction of
 * InMemoryTransactionManager, like the real one; `committed` is what the outbox would hold.
 */
export class InMemoryDomainEventRecorder implements DomainEventRecorder {
  readonly committed: DomainEvent[] = [];
  #buffer: DomainEvent[] | null = null;
  #published = 0;
  #metadata: CommandMetadata | null = null;

  constructor(
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  record(events: readonly AggregateEvent[]): void {
    if (this.#buffer === null || this.#metadata === null) {
      throw new Error('events are recorded only inside a transaction (ADR-020)');
    }
    const metadata = this.#metadata;
    for (const event of events) {
      this.#buffer.push(
        toDomainEvent(event, {
          eventId: this.ids.next(),
          occurredAt: this.clock.now(),
          correlationId: metadata.correlationId,
          causationId: metadata.commandId,
          userId: metadata.userId,
        }),
      );
    }
  }

  takeUnpublished(): readonly DomainEvent[] {
    if (this.#buffer === null) return [];
    const events = this.#buffer.slice(this.#published);
    this.#published = this.#buffer.length;
    return events;
  }

  begin(metadata: CommandMetadata): void {
    this.#buffer = [];
    this.#published = 0;
    this.#metadata = metadata;
  }

  commit(): void {
    this.committed.push(...oneStateMessagePerAggregate(this.#buffer ?? []));
    this.end();
  }

  rollback(): void {
    this.end();
  }

  private end(): void {
    this.#buffer = null;
    this.#metadata = null;
  }
}

/**
 * The in-memory double of the TransactionManager port (TST-5): the same contract as the Drizzle one - commit on `ok`,
 * roll back on `err` or an exception, refuse a nested command - without a database.
 */
export class InMemoryTransactionManager implements TransactionManager {
  commits = 0;
  rollbacks = 0;
  #open = false;

  constructor(private readonly recorder?: InMemoryDomainEventRecorder) {}

  async execute<T, E>(
    work: () => Promise<Result<T, E>>,
    metadata: CommandMetadata,
  ): Promise<Result<T, E>> {
    if (this.#open)
      throw new Error('APP-9: a command cannot run inside the transaction of another');
    this.#open = true;
    this.recorder?.begin(metadata);
    try {
      const result = await work();
      if (result.isOk()) {
        this.recorder?.commit();
        this.commits += 1;
      } else {
        this.recorder?.rollback();
        this.rollbacks += 1;
      }
      return result;
    } catch (error) {
      this.recorder?.rollback();
      this.rollbacks += 1;
      throw error;
    } finally {
      this.#open = false;
    }
  }
}
