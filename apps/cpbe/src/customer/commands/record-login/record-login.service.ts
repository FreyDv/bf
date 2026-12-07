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
import { EmailTakenError, type EmailRefusal } from '../../domain/customer.errors.js';
import { CustomerStatus } from '../../domain/customer.types.js';
import { Email } from '../../domain/value-objects/email.value-object.js';
import { RecordLogin } from './record-login.command.js';

const DAY = 24 * 60 * 60 * 1000;
/** How long access events are kept (specs/customer-access, owner 2026-12-06). */
const ACCESS_EVENT_RETENTION = 365 * DAY;
/** How long a registration may stay pending before it counts as abandoned. */
const PENDING_LIFETIME = DAY;

/**
 * An accepted login (specs/customer-access, Algorithms 4-8): the customer is completed if the registration event never
 * arrived (or created after the checks, for a social login), the email Auth0 now has is taken over, the login is
 * logged, and what expired is removed - all in the command's one transaction. A refusal changes nothing.
 */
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

    const byAuth0UserId = await this.customers.findByAuth0UserId(command.auth0UserId);
    const byEmail =
      byAuth0UserId === null ? await this.customers.findByEmail(email.value.value) : null;
    const checksEmail = byAuth0UserId === null && byEmail?.status !== CustomerStatus.Pending;
    const activation = resolveActivation(
      { auth0UserId: command.auth0UserId, email: email.value, facts, now, newId: this.ids.next() },
      byAuth0UserId,
      byEmail,
      checksEmail ? await this.blocklist.entriesFor(email.value) : [],
    );
    if (activation.isErr()) return err(activation.error);
    const { customer, activated } = activation.value;

    // A new email in Auth0 is taken over unless another active customer has it (Algorithms 5). A pending registration
    // of that email gives way: it could only end in EMAIL_TAKEN once this customer holds the address.
    if (customer.email !== email.value.value) {
      const holder = await this.customers.findByEmail(email.value.value);
      if (holder?.status === CustomerStatus.Active) return err(new EmailTakenError());
      if (holder !== null) {
        holder.discard();
        await this.customers.save(holder);
      }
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

    await this.accessLog.removeOccurredBefore(new Date(now.getTime() - ACCESS_EVENT_RETENTION));
    for (const abandoned of await this.customers.findPendingSince(
      new Date(now.getTime() - PENDING_LIFETIME),
    )) {
      abandoned.discard();
      await this.customers.save(abandoned);
    }
    return ok(undefined);
  }
}
