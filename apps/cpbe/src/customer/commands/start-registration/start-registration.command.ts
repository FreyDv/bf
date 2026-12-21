import { Command, type CommandMetadata } from '@bf/kernel';
import type { EmailRefusal } from '../../domain/customer.errors.js';

/** Approve an email before its Auth0 account exists (pre-user-registration, specs/customer-access). */
export class StartRegistration extends Command<void, EmailRefusal> {
  constructor(
    metadata: CommandMetadata,
    readonly email: string,
  ) {
    super(metadata);
  }
}
