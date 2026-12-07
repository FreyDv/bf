import type { Result } from './result.js';
import type { Command, Query } from './command.js';
import type { DomainEvent } from './domain-event.js';

/** One application service per command (APP-3); returns no business data (APP-7). */
export interface CommandHandler<C extends Command, T = void, E = never> {
  execute(command: C): Promise<Result<T, E>>;
}

/** Reads and changes nothing (APP-10). */
export interface QueryHandler<Q extends Query, T, E = never> {
  execute(query: Q): Promise<Result<T, E>>;
}

/**
 * An in-process reaction to an event of the same transaction (APP-13, DOM-EV2). It runs a consequence the command
 * already decided, so it returns nothing; a failure is technical and throws, which rolls the command back.
 */
export interface DomainEventHandler {
  handle(event: DomainEvent): Promise<void>;
}
