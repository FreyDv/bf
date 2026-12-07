import type { DomainEventRecorder, TransactionManager } from '@bf/kernel';
import type { CommandMiddleware } from './command-bus.js';
import type { HandlerRegistry } from './handler-registry.js';

// A reaction that records events whose reactions record events again ends here instead of looping forever.
const MAX_ROUNDS = 20;

/**
 * Runs every command in one transaction (ADR-020 items 2-3, APP-11): the handler, then the in-process reactions to
 * the events it recorded, round after round until no new event is left (APP-13); the transaction manager then writes
 * the outbox and commits. An `err` result skips the reactions and rolls back.
 */
export function transactionMiddleware(
  transactions: TransactionManager,
  recorder: DomainEventRecorder,
  registry: HandlerRegistry,
): CommandMiddleware {
  return (command, next) =>
    transactions.execute(async () => {
      const result = await next();
      if (result.isErr()) return result;
      for (let round = 0; ; round += 1) {
        const events = recorder.takeUnpublished();
        if (events.length === 0) break;
        if (round === MAX_ROUNDS) {
          throw new Error(`in-process reactions still record events after ${MAX_ROUNDS} rounds`);
        }
        for (const event of events) {
          for (const handler of registry.eventHandlers(event)) await handler.handle(event);
        }
      }
      return result;
    }, command.metadata);
}
