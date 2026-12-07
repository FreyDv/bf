import { err, ok, type Result } from '@bf/kernel';
import { Customer } from './customer.aggregate.js';
import { EmailBlockedError, EmailTakenError } from './customer.errors.js';
import { CustomerStatus, type AccessFacts, type BlocklistEntry } from './customer.types.js';
import type { Email } from './value-objects/email.value-object.js';

/**
 * Whether an email may belong to a customer (specs/customer-access, Algorithms 2.2, 2.3): not on the stop list - the
 * address, or the domain as a whole (a subdomain is not covered) - and not held by another active customer. The stop
 * list goes first, so a blocked address is told it is blocked, not taken. Spans the customer and the stop list, so it
 * is a domain service (DOM-S1); `holder` is the customer already stored under this email, `self` the Auth0 id asking.
 */
export function checkEmailEligibility(
  email: Email,
  blocklist: readonly BlocklistEntry[],
  holder: Customer | null,
  self: string | null,
): Result<void, EmailBlockedError | EmailTakenError> {
  const blocked = blocklist.some(
    (entry) =>
      (entry.kind === 'address' && entry.value === email.value) ||
      (entry.kind === 'domain' && entry.value === email.domain),
  );
  if (blocked) return err(new EmailBlockedError());
  if (holder !== null && holder.status === CustomerStatus.Active && holder.auth0UserId !== self) {
    return err(new EmailTakenError());
  }
  return ok(undefined);
}

/** What an Auth0 account that has logged in or registered looks like to the activation rule. */
export interface ActivationRequest {
  readonly auth0UserId: string;
  readonly email: Email;
  readonly facts: AccessFacts;
  readonly now: Date;
  /** The id a customer created here gets. */
  readonly newId: string;
}

/** The customer that now stands for the Auth0 account, and whether this call made it active. */
export interface Activation {
  readonly customer: Customer;
  readonly activated: boolean;
}

/**
 * The completion rule (specs/customer-access, Algorithms 4): the customer of this Auth0 id if one exists; otherwise the
 * pending customer of the email becomes active (its email was approved before the account existed, so it is not checked
 * again); otherwise - a social login, or the pending one expired - the email is checked and the customer is created
 * already active. Another active customer with the email refuses.
 */
export function resolveActivation(
  request: ActivationRequest,
  byAuth0UserId: Customer | null,
  byEmail: Customer | null,
  blocklist: readonly BlocklistEntry[],
): Result<Activation, EmailBlockedError | EmailTakenError> {
  if (byAuth0UserId !== null) return ok({ customer: byAuth0UserId, activated: false });

  if (byEmail?.status === CustomerStatus.Pending) {
    byEmail.activate(request.auth0UserId, request.facts, request.now);
    return ok({ customer: byEmail, activated: true });
  }

  return checkEmailEligibility(request.email, blocklist, byEmail, request.auth0UserId).map(() => ({
    customer: Customer.createActive(
      request.newId,
      request.email,
      request.auth0UserId,
      request.facts,
      request.now,
    ),
    activated: true,
  }));
}
