import { Command, type CommandMetadata } from '@bf/kernel';
import type { EmailRefusal } from '../../domain/customer.errors.js';

/** The Auth0 account exists: make its customer active (post-user-registration, specs/customer-access). */
export class CompleteRegistration extends Command<void, EmailRefusal> {
  constructor(
    metadata: CommandMetadata,
    readonly eventId: string,
    readonly auth0UserId: string,
    readonly email: string,
    readonly connection: string,
    readonly occurredAt: Date,
  ) {
    super(metadata);
  }
}
