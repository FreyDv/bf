import type { Result } from './result.js';
import type { CommandMetadata } from './command.js';

/**
 * One transaction per command (ADR-020 items 1-4, APP-11): `work` runs inside it, the outbox rows are written before
 * COMMIT, and only an `ok` result commits; an `err` result or an exception rolls back and drops the recorded events.
 * A command started inside an open transaction is an error (APP-9).
 */
export interface TransactionManager {
  execute<T, E>(
    work: () => Promise<Result<T, E>>,
    metadata: CommandMetadata,
  ): Promise<Result<T, E>>;
}
