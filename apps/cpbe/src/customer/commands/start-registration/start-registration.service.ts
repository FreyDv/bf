import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, CommandHandlerFor, ID_GENERATOR } from '@bf/command-bus';
import {
  err,
  ok,
  type Clock,
  type CommandHandler,
  type IdGenerator,
  type Result,
} from '@bf/kernel';
import type { CustomerRepository } from '../../application/ports/customer.repository.port.js';
import type { EmailBlocklist } from '../../application/ports/email-blocklist.port.js';
import { CUSTOMER_REPOSITORY, EMAIL_BLOCKLIST } from '../../customer.tokens.js';
import { checkEmailEligibility } from '../../domain/customer-access.domain-service.js';
import { Customer } from '../../domain/customer.aggregate.js';
import type { EmailRefusal } from '../../domain/customer.errors.js';
import { Email } from '../../domain/value-objects/email.value-object.js';
import { StartRegistration } from './start-registration.command.js';

/**
 * Before the Auth0 account exists (specs/customer-access, Algorithms 1-3): the email is checked, then a pending customer
 * is created, or the pending one of the same email starts over. Nothing is logged as an access event yet.
 */
@Injectable()
@CommandHandlerFor(StartRegistration)
export class StartRegistrationService implements CommandHandler<
  StartRegistration,
  void,
  EmailRefusal
> {
  constructor(
    @Inject(CUSTOMER_REPOSITORY) private readonly customers: CustomerRepository,
    @Inject(EMAIL_BLOCKLIST) private readonly blocklist: EmailBlocklist,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async execute(command: StartRegistration): Promise<Result<void, EmailRefusal>> {
    const email = Email.create(command.email);
    if (email.isErr()) return err(email.error);

    await this.customers.lockEmails([email.value.value]);
    const holder = await this.customers.findByEmail(email.value.value);
    const eligible = checkEmailEligibility(
      email.value,
      await this.blocklist.entriesFor(email.value),
      holder,
      null,
    );
    if (eligible.isErr()) return err(eligible.error);

    const now = this.clock.now();
    if (holder === null) {
      await this.customers.save(Customer.startRegistration(this.ids.next(), email.value, now));
    } else {
      holder.restartRegistration(now);
      await this.customers.save(holder);
    }
    return ok(undefined);
  }
}
