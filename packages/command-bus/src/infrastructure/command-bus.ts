import type { Command, Query, Result } from '@bf/kernel';
import type { HandlerRegistry } from './handler-registry.js';

type AnyResult = Result<unknown, unknown>;

// A handler written without the Result type (ERR-2) would otherwise reach the transaction middleware, which reads
// `isErr`, and fail there with a message naming neither the handler nor the cause.
function assertResult(value: unknown, handler: object): AnyResult {
  const candidate = value as Partial<AnyResult> | null | undefined;
  if (typeof candidate?.isOk !== 'function' || typeof candidate.isErr !== 'function') {
    throw new Error(
      `${handler.constructor.name} returned something that is neither ok nor err (ERR-2)`,
    );
  }
  return value as AnyResult;
}

/** A step around every command, outermost first; `next` runs the rest of the chain and the handler (APP-8). */
export type CommandMiddleware = (
  command: Command,
  next: () => Promise<AnyResult>,
) => Promise<AnyResult>;

/**
 * Sends a command to its one handler through the middleware chain (APP-8, ADR-020 item 2). The caller names the
 * result type its handler declares; the bus does not change it.
 */
export class CommandBus {
  constructor(
    private readonly registry: HandlerRegistry,
    private readonly middlewares: readonly CommandMiddleware[],
  ) {}

  async execute<T = void, E = never>(command: Command): Promise<Result<T, E>> {
    const handler = this.registry.command(command);
    const run = (index: number): Promise<AnyResult> => {
      const middleware = this.middlewares[index];
      return middleware === undefined
        ? handler.execute(command).then((result: unknown) => assertResult(result, handler))
        : middleware(command, () => run(index + 1));
    };
    return (await run(0)) as Result<T, E>;
  }
}

/** Sends a query to its handler; no middleware, so a query never gets a transaction (APP-10). */
export class QueryBus {
  constructor(private readonly registry: HandlerRegistry) {}

  async execute<T, E = never>(query: Query): Promise<Result<T, E>> {
    const handler = this.registry.query(query);
    return assertResult(await handler.execute(query), handler) as Result<T, E>;
  }
}
