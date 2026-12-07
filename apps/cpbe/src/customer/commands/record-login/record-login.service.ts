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
import {
  abandonedRegistrationCutoff,
  accessEventCutoff,
  displaceUnverifiedHolder,
  resolveActivation,
  takeOverEmail,
} from '../../domain/customer-access.domain-service.js';
import type { EmailRefusal } from '../../domain/customer.errors.js';
import { Email } from '../../domain/value-objects/email.value-object.js';
import { RecordLogin } from './record-login.command.js';

/**
 * An accepted login (specs/customer-access, Algorithms 2.3-8): an unverified holder of the email gives way to a verified
 * account, the customer is completed if the registration event never arrived (or created after the checks, for a social
 * login), the email Auth0 now has is taken over, the login is logged, and what expired is removed - all in the
 * command's one transaction. A refusal changes nothing, a displacement included.
 */
/** Abandoned registrations removed per login at most: a spam wave must not push a login past the Action's 2 s. */
const CLEANUP_BATCH = 100;

@Injectable()
@CommandHandlerFor(RecordLogin)
export class RecordLoginService implements CommandHandler<RecordLogin, void, EmailRefusal> {
  constructor(
    @Inject(CUSTOMER_REPOSITORY) private readonly customers: CustomerRepository,
    @Inject(EMAIL_BLOCKLIST) private readonly blocklist: EmailBlocklist,
    @Inject(ACCESS_LOG) private readonly accessLog: AccessLog,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(ID_GENERATOR) private readonly ids: IdGenerator,
  ) {}

  async execute(command: RecordLogin): Promise<Result<void, EmailRefusal>> {
    if (await this.accessLog.has(command.eventId)) return ok(undefined);
    const email = Email.create(command.email);
    if (email.isErr()) return err(email.error);
    const now = this.clock.now();
    const facts = { connection: command.connection, occurredAt: command.occurredAt };

    await this.customers.lockAccount(command.auth0UserId);
    const current = await this.customers.emailOf(command.auth0UserId);
    await this.customers.lockEmails(
      current === null ? [email.value.value] : [email.value.value, current],
    );

    const byAuth0UserId = await this.customers.findByAuth0UserId(command.auth0UserId);
    let holder = await this.customers.findByEmail(email.value.value);
    const displaced = displaceUnverifiedHolder(holder, command.auth0UserId, command.emailVerified);
    if (displaced !== null) {
      await this.accessLog.removeOf(displaced.id);
      await this.customers.save(displaced);
      holder = null;
    }

    const activation = resolveActivation(
      { auth0UserId: command.auth0UserId, email: email.value, facts, now, newId: this.ids.next() },
      byAuth0UserId,
      byAuth0UserId === null ? holder : null,
      await this.blocklist.entriesFor(email.value),
    );
    if (activation.isErr()) return err(activation.error);
    const { customer, activated } = activation.value;

    if (customer.email !== email.value.value) {
      const takeOver = takeOverEmail(customer, email.value, holder);
      if (takeOver.isErr()) return err(takeOver.error);
      if (takeOver.value !== null) await this.customers.save(takeOver.value);
    }

    customer.recordLogin({
      ...facts,
      eventId: command.eventId,
      email: email.value,
      emailVerified: command.emailVerified,
    });
    await this.customers.save(customer);

    const entry = {
      customerId: customer.id,
      auth0UserId: command.auth0UserId,
      email: customer.email,
      connection: command.connection,
      ip: command.ip,
      userAgent: command.userAgent,
      occurredAt: command.occurredAt,
    };
    if (activated) {
      await this.accessLog.append({ ...entry, eventId: this.ids.next(), kind: 'registration' });
    }
    await this.accessLog.append({ ...entry, eventId: command.eventId, kind: 'login' });

    await this.accessLog.removeOccurredBefore(accessEventCutoff(now));
    for (const abandoned of await this.customers.findPendingSince(
      abandonedRegistrationCutoff(now),
      CLEANUP_BATCH,
    )) {
      abandoned.discard();
      await this.customers.save(abandoned);
    }
    return ok(undefined);
  }
}
