import type { Customer } from '../../domain/customer.aggregate.js';

/**
 * The customers (INF-4). A command first takes the locks of what it may touch - `lockAccount`, then `lockEmails` once
 * with every email involved - and only then reads rows (locked until COMMIT). Every command takes them in this order
 * (account, then emails sorted), so two commands never wait on each other in a cycle, even when two customers swap
 * emails (specs/customer-access, Algorithms 3, 4). `save` writes the aggregate, or removes a discarded one, and hands
 * its events to the outbox (ADR-020 item 8).
 */
export interface CustomerRepository {
  lockAccount(auth0UserId: string): Promise<void>;
  /** Locks the emails in sorted order; call once per command, after `lockAccount`. */
  lockEmails(emails: readonly string[]): Promise<void>;
  /** The email of the customer of this account, read without a row lock: only a command holding the account changes it. */
  emailOf(auth0UserId: string): Promise<string | null>;
  findByAuth0UserId(auth0UserId: string): Promise<Customer | null>;
  findByEmail(email: string): Promise<Customer | null>;
  /** At most `limit` abandoned registrations (pending since before `cutoff`), oldest first, skipping rows in use. */
  findPendingSince(cutoff: Date, limit: number): Promise<Customer[]>;
  save(customer: Customer): Promise<void>;
}
