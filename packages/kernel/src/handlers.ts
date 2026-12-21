import type { Result } from './result.js';
import type { AnyCommand, AnyQuery, Command, Query } from './command.js';
import type { DomainEvent } from './domain-event.js';

/** The Result a command or a query declares. */
export type ResultOf<M extends AnyCommand | AnyQuery> =
  M extends Command<infer T, infer E>
    ? Result<T, E>
    : M extends Query<infer T, infer E>
      ? Result<T, E>
      : never;

/** One application service per command (APP-3); returns what the command declares, no business data (APP-7). */
export interface CommandHandler<C extends AnyCommand> {
  execute(command: C): Promise<ResultOf<C>>;
}

/** Reads and changes nothing (APP-10); returns what the query declares. */
export interface QueryHandler<Q extends AnyQuery> {
  execute(query: Q): Promise<ResultOf<Q>>;
}

/**
 * An in-process reaction to an event of the same transaction (APP-13, DOM-EV2). It runs a consequence the command
 * already decided, so it returns nothing; a failure is technical and throws, which rolls the command back.
 */
export interface DomainEventHandler {
  handle(event: DomainEvent): Promise<void>;
}
