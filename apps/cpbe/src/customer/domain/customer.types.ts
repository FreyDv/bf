/** Where a customer is (specs/customer-access, state machine). */
export enum CustomerStatus {
  /** The email passed the checks before the Auth0 account exists. */
  Pending = 'pending',
  /** The Auth0 account exists and its id is known. */
  Active = 'active',
}

/** What the Auth0 Action says about a registration or a login: the connection and when it happened. */
export interface AccessFacts {
  /** The Auth0 connection: `Username-Password-Authentication`, `google-oauth2`, ... */
  readonly connection: string;
  readonly occurredAt: Date;
}

/** An entry of the stop list (`email_blocklist`). */
export interface BlocklistEntry {
  readonly kind: 'address' | 'domain';
  readonly value: string;
}
