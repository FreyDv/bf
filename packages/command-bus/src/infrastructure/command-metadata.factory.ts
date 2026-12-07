import type { Clock, CommandMetadata, IdGenerator, RequestContext } from '@bf/kernel';

// The outbox column `user_id` is uuid (ADR-021 item 5): a malformed id would fail the INSERT at COMMIT, after the
// command's work is done, with a database error far from the adapter that passed it.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CommandMetadataInput {
  /** A UUID of the acting user (the outbox column is uuid, ADR-021 item 5). */
  readonly userId?: string | null;
  readonly causationId?: string | null;
}

/**
 * Builds the metadata of a command for its driving adapter (APP-6): a new command id, the request's correlation id or
 * a new one outside a request (ADR-021 item 5), the time of the Clock port.
 */
export class CommandMetadataFactory {
  constructor(
    private readonly ids: IdGenerator,
    private readonly clock: Clock,
    private readonly context: RequestContext,
  ) {}

  /** Throws on a `userId` that is not a UUID: a driving adapter maps its caller to the user's id first (VAL-1). */
  create(input: CommandMetadataInput = {}): CommandMetadata {
    if (input.userId !== undefined && input.userId !== null && !UUID.test(input.userId)) {
      throw new Error(
        'command metadata: userId must be a UUID (the outbox user_id column is uuid)',
      );
    }
    return {
      commandId: this.ids.next(),
      correlationId: this.context.correlationId ?? this.ids.next(),
      causationId: input.causationId ?? null,
      userId: input.userId ?? null,
      timestamp: this.clock.now(),
    };
  }
}
