/**
 * Who asked and in which request (APP-6). Built by the driving adapter through the bus's metadata factory, never in a
 * handler; the ids and the time come from the IdGenerator and Clock ports (DEP-6).
 */
export interface CommandMetadata {
  readonly commandId: string;
  readonly correlationId: string;
  /** The event or command that caused this one; null when a request started it. */
  readonly causationId: string | null;
  /** A UUID of the acting user, or null (the outbox column is uuid, ADR-021 item 5). */
  readonly userId: string | null;
  readonly timestamp: Date;
}

// Type-only keys: `declare` emits nothing, so no instance ever has them. They differ, so that a command does not pass
// for a query and run outside a transaction.
declare const COMMAND_RESULT: unique symbol;
declare const QUERY_RESULT: unique symbol;

/**
 * An intent in the imperative (`PlaceOrder`), immutable, one action (APP-5, APP-6). Subclasses add readonly fields and
 * name what the handler answers: `T` on ok (APP-7), `E` the refusals (ERR-2); the bus and the handler take both from
 * here. `T` has no default, so a command that does not say what it returns does not compile.
 */
export abstract class Command<T, E = never> {
  declare readonly [COMMAND_RESULT]?: { readonly ok: T; readonly err: E };

  protected constructor(readonly metadata: CommandMetadata) {}
}

/** A read request (APP-5, APP-10) with its answer; it carries no transaction and no metadata of a write. */
export abstract class Query<T, E = never> {
  declare readonly [QUERY_RESULT]?: { readonly ok: T; readonly err: E };
}

/** Any command, whatever it answers: for the code that carries commands without looking inside. */
export type AnyCommand = Command<unknown, unknown>;

/** Any query, whatever it answers. */
export type AnyQuery = Query<unknown, unknown>;
