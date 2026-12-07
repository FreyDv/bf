import { AggregateRoot, type JsonObject } from '@bf/kernel';
import { CustomerStatus, type AccessFacts } from './customer.types.js';
import type { Email } from './value-objects/email.value-object.js';

interface CustomerProps {
  email: string;
  status: CustomerStatus;
  auth0UserId: string | null;
  emailVerified: boolean;
  createdAt: Date;
  activatedAt: Date | null;
}

/** A customer as the repository stores it; `restore` rebuilds the aggregate from it (VAL-4 is the mapper's). */
export interface CustomerSnapshot extends CustomerProps {
  readonly id: string;
  readonly version: number;
}

/** What a login brings besides the connection and the time. */
export interface LoginFacts extends AccessFacts {
  readonly eventId: string;
  readonly email: Email;
  readonly emailVerified: boolean;
}

/**
 * A user of checkpoints as cpbe knows them (specs/customer-access, ADR-031 item 33). `pending`: the email was approved
 * before the Auth0 account existed; `active`: the account exists and its id (`sub`) is known. The state changes only
 * through the methods below (DOM-E3); `active` holds exactly when the Auth0 id and the activation time are set.
 */
export class Customer extends AggregateRoot<CustomerProps> {
  protected get aggregateType(): string {
    return 'CUSTOMER';
  }

  /** Before the Auth0 account exists (pre-user-registration): the email passed its checks. */
  static startRegistration(id: string, email: Email, now: Date): Customer {
    return new Customer(
      id,
      {
        email: email.value,
        status: CustomerStatus.Pending,
        auth0UserId: null,
        emailVerified: false,
        createdAt: now,
        activatedAt: null,
      },
      0,
      true,
    );
  }

  /**
   * Created already active: no pending customer exists (a social login, or the pending one expired). The caller checked
   * the email first (EmailEligibility).
   */
  static createActive(
    id: string,
    email: Email,
    auth0UserId: string,
    facts: AccessFacts,
    now: Date,
  ): Customer {
    const customer = new Customer(
      id,
      {
        email: email.value,
        status: CustomerStatus.Active,
        auth0UserId,
        emailVerified: false,
        createdAt: now,
        activatedAt: now,
      },
      0,
      true,
    );
    customer.recordActivated(facts);
    return customer;
  }

  static restore(snapshot: CustomerSnapshot): Customer {
    const { id, version, ...props } = snapshot;
    const customer = new Customer(id, { ...props }, version, false);
    customer.validate();
    return customer;
  }

  get email(): string {
    return this.props.email;
  }

  get status(): CustomerStatus {
    return this.props.status;
  }

  get auth0UserId(): string | null {
    return this.props.auth0UserId;
  }

  get emailVerified(): boolean {
    return this.props.emailVerified;
  }

  get createdAt(): Date {
    return this.props.createdAt;
  }

  get activatedAt(): Date | null {
    return this.props.activatedAt;
  }

  /** A pending customer started before `cutoff` is an abandoned registration. */
  isPendingSince(cutoff: Date): boolean {
    return this.props.status === CustomerStatus.Pending && this.props.createdAt < cutoff;
  }

  /** The same email asks again before the account exists: the pending registration starts over. */
  restartRegistration(now: Date): void {
    this.assertStatus(CustomerStatus.Pending, 'restart a registration');
    this.change('createdAt', now);
  }

  /** The Auth0 account exists: the pending customer gets its id (post-user-registration, or the first login). */
  activate(auth0UserId: string, facts: AccessFacts, now: Date): void {
    this.assertStatus(CustomerStatus.Pending, 'activate');
    this.change('status', CustomerStatus.Active);
    this.change('auth0UserId', auth0UserId);
    this.change('activatedAt', now);
    this.recordActivated(facts);
  }

  /** An accepted login of this customer; a new email in Auth0 replaces the stored one (the caller checked it). */
  recordLogin(facts: LoginFacts): void {
    this.assertStatus(CustomerStatus.Active, 'record a login');
    this.change('email', facts.email.value);
    this.change('emailVerified', facts.emailVerified);
    this.record('LOGGED_IN', {
      eventId: facts.eventId,
      connection: facts.connection,
      occurredAt: facts.occurredAt.toISOString(),
    });
  }

  /**
   * The verified owner of this email (`byAuth0UserId`) logs in: an active customer whose email was never verified gives
   * way and is removed, with DISPLACED (owner 2026-12-07). A verified customer is never displaced.
   */
  displace(byAuth0UserId: string): void {
    this.assertStatus(CustomerStatus.Active, 'be displaced');
    if (this.props.emailVerified || this.props.auth0UserId === byAuth0UserId) {
      throw new Error(
        `customer ${this.id}: only an unverified customer gives way to another account`,
      );
    }
    this.markDeleted();
    this.record('DISPLACED', { byAuth0UserId });
  }

  /** An abandoned registration is removed; an active customer only by `displace`. */
  discard(): void {
    this.assertStatus(CustomerStatus.Pending, 'discard');
    this.markDeleted();
  }

  protected override validate(): void {
    const active = this.props.status === CustomerStatus.Active;
    if (
      active !== (this.props.auth0UserId !== null) ||
      active !== (this.props.activatedAt !== null)
    ) {
      throw new Error(
        `customer ${this.id}: active must hold exactly when the Auth0 id and the activation time are set`,
      );
    }
  }

  protected state(): JsonObject {
    return {
      id: this.id,
      email: this.props.email,
      status: this.props.status,
      auth0UserId: this.props.auth0UserId,
      emailVerified: this.props.emailVerified,
      createdAt: this.props.createdAt.toISOString(),
      activatedAt: this.props.activatedAt?.toISOString() ?? null,
    };
  }

  private recordActivated(facts: AccessFacts): void {
    this.record('ACTIVATED', {
      auth0UserId: this.props.auth0UserId,
      connection: facts.connection,
      occurredAt: facts.occurredAt.toISOString(),
    });
  }

  private assertStatus(expected: CustomerStatus, action: string): void {
    if (this.props.status !== expected) {
      throw new Error(`customer ${this.id}: cannot ${action} in status ${this.props.status}`);
    }
  }
}
