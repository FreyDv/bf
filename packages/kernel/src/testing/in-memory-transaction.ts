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

interface Frame {
  readonly metadata: CommandMetadata;
  readonly buffer: DomainEvent[];
  published: number;
}

/**
 * The in-memory double of the DomainEventRecorder port (TST-5). It records only inside a transaction of the
 * InMemoryTransactionManager it is given to, like the real one; `committed` is what the outbox would hold.
 */
export class InMemoryDomainEventRecorder implements DomainEventRecorder {
  readonly committed: DomainEvent[] = [];
  #frame: Frame | null = null;

  constructor(
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
  ) {}

  record(events: readonly AggregateEvent[]): void {
    const frame = this.#frame;
    if (frame === null) throw new Error('events are recorded only inside a transaction (ADR-020)');
    for (const event of events) {
      frame.buffer.push(
        toDomainEvent(event, {
          eventId: this.ids.next(),
          occurredAt: this.clock.now(),
          correlationId: frame.metadata.correlationId,
          causationId: frame.metadata.commandId,
          userId: frame.metadata.userId,
        }),
      );
    }
  }

  takeUnpublished(): readonly DomainEvent[] {
    const frame = this.#frame;
    if (frame === null) return [];
    const events = frame.buffer.slice(frame.published);
    frame.published = frame.buffer.length;
    return events;
  }

  /** Called by the InMemoryTransactionManager; not for tests. */
  begin(metadata: CommandMetadata): void {
    this.#frame = { metadata, buffer: [], published: 0 };
  }

  /** Called by the InMemoryTransactionManager on COMMIT; not for tests. */
  commit(): void {
    this.committed.push(...oneStateMessagePerAggregate(this.#frame?.buffer ?? []));
    this.#frame = null;
  }

  /** Called by the InMemoryTransactionManager on ROLLBACK; not for tests. */
  rollback(): void {
    this.#frame = null;
  }
}

/**
 * The in-memory double of the TransactionManager port (TST-5): the same contract as the Drizzle one - commit on `ok`,
 * roll back on `err` or an exception, refuse a command inside another (APP-9) - without a database.
 *
 * Limitation: one command at a time. The real manager keeps a transaction per async context (AsyncLocalStorage); the
 * kernel compiles without Node's types (`types: []`, ADR-013 item 8), so this double cannot, and refuses a second
 * command while one is open, whether nested or concurrent. Concurrency is covered by the e2e tests of @bf/database.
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
    if (this.#open) {
      throw new Error(
        'APP-9: a command cannot run inside the transaction of another (this double also runs one command at a time)',
      );
    }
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
