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

/** An intent in the imperative (`PlaceOrder`), immutable, one action (APP-5, APP-6). Subclasses add readonly fields. */
export abstract class Command {
  protected constructor(readonly metadata: CommandMetadata) {}
}

/** A read request (APP-5, APP-10); it carries no transaction and no metadata of a write. */
export abstract class Query {}
