import { Command, type CommandMetadata } from '@bf/kernel';
import type { EmailRefusal } from '../../domain/customer.errors.js';

/** Record an accepted login, completing the customer if needed (post-login, specs/customer-access). */
export class RecordLogin extends Command<void, EmailRefusal> {
  constructor(
    metadata: CommandMetadata,
    readonly eventId: string,
    readonly auth0UserId: string,
    readonly email: string,
    readonly emailVerified: boolean,
    readonly connection: string,
    readonly ip: string | null,
    readonly userAgent: string | null,
    readonly occurredAt: Date,
  ) {
    super(metadata);
  }
}
