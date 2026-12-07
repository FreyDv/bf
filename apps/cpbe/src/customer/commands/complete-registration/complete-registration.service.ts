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
import type { AccessLog } from '../../application/ports/access-log.port.js';
import type { CustomerRepository } from '../../application/ports/customer.repository.port.js';
import type { EmailBlocklist } from '../../application/ports/email-blocklist.port.js';
import { ACCESS_LOG, CUSTOMER_REPOSITORY, EMAIL_BLOCKLIST } from '../../customer.tokens.js';
import { resolveActivation } from '../../domain/customer-access.domain-service.js';
import type { EmailRefusal } from '../../domain/customer.errors.js';
import { Email } from '../../domain/value-objects/email.value-object.js';
import { CompleteRegistration } from './complete-registration.command.js';

/**
 * The Auth0 account exists (specs/customer-access, Algorithms 4, 7): its customer becomes active and the registration
 * is logged. Delivery is not guaranteed, so the first login does the same when this never arrives; a repeat of the
 * event, or a customer already active, changes nothing.
 */
@Injectable()
@CommandHandlerFor(CompleteRegistration)
export class CompleteRegistrationService implements CommandHandler<
  CompleteRegistration,
  void,
  EmailRefusal
> {
  constructor(
    @Inject(CUSTOMER_REPOSITORY) private readonly customers: CustomerRepository,
    @Inject(EMAIL_BLOCKLIST) private readonly blocklist: EmailBlocklist,
    @Inject(ACCESS_LOG) private readonly accessLog: AccessLog,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async execute(command: CompleteRegistration): Promise<Result<void, EmailRefusal>> {
    if (await this.accessLog.has(command.eventId)) return ok(undefined);
    const email = Email.create(command.email);
    if (email.isErr()) return err(email.error);

    await this.customers.lockAccount(command.auth0UserId);
    const current = await this.customers.emailOf(command.auth0UserId);
    await this.customers.lockEmails(
      current === null ? [email.value.value] : [email.value.value, current],
    );

    const byAuth0UserId = await this.customers.findByAuth0UserId(command.auth0UserId);
    const byEmail =
      byAuth0UserId === null ? await this.customers.findByEmail(email.value.value) : null;
    const activation = resolveActivation(
      {
        auth0UserId: command.auth0UserId,
        email: email.value,
        facts: { connection: command.connection, occurredAt: command.occurredAt },
        now: this.clock.now(),
        newId: this.ids.next(),
      },
      byAuth0UserId,
      byEmail,
      await this.blocklist.entriesFor(email.value),
    );
    if (activation.isErr()) return err(activation.error);
    if (!activation.value.activated) return ok(undefined);

    const { customer } = activation.value;
    await this.customers.save(customer);
    await this.accessLog.append({
      eventId: command.eventId,
      customerId: customer.id,
      kind: 'registration',
      auth0UserId: command.auth0UserId,
      email: customer.email,
      connection: command.connection,
      ip: null,
      userAgent: null,
      occurredAt: command.occurredAt,
    });
    return ok(undefined);
  }
}
