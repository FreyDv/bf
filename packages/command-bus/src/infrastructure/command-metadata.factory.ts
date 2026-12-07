import type { Clock, CommandMetadata, IdGenerator, RequestContext } from '@bf/kernel';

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

  create(input: CommandMetadataInput = {}): CommandMetadata {
    return {
      commandId: this.ids.next(),
      correlationId: this.context.correlationId ?? this.ids.next(),
      causationId: input.causationId ?? null,
      userId: input.userId ?? null,
      timestamp: this.clock.now(),
    };
  }
}
