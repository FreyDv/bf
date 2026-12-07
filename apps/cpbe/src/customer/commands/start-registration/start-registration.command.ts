import { Command, type CommandMetadata } from '@bf/kernel';

/** Approve an email before its Auth0 account exists (pre-user-registration, specs/customer-access). */
export class StartRegistration extends Command {
  constructor(
    metadata: CommandMetadata,
    readonly email: string,
  ) {
    super(metadata);
  }
}
