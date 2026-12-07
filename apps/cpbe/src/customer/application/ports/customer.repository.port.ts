import type { Customer } from '../../domain/customer.aggregate.js';

/**
 * The customers (INF-4). Inside a command a found row is locked until COMMIT, so two calls for the same Auth0 account
 * or email decide one after the other (specs/customer-access, Algorithms 4). `save` writes the aggregate, or removes a
 * discarded one, and hands its events to the outbox (ADR-020 item 8).
 */
export interface CustomerRepository {
  findByAuth0UserId(auth0UserId: string): Promise<Customer | null>;
  findByEmail(email: string): Promise<Customer | null>;
  /** Pending customers whose registration started before `cutoff`: the abandoned ones. */
  findPendingSince(cutoff: Date): Promise<Customer[]>;
  save(customer: Customer): Promise<void>;
}
