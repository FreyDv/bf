import type { DomainEventRecorder } from '@bf/kernel';
import { Customer, type CustomerSnapshot } from '../../domain/customer.aggregate.js';
import type { CustomerRepository } from './customer.repository.port.js';

/**
 * The in-memory double of CustomerRepository (TST-5): stores snapshots, so a test sees only what was saved, and hands
 * the events to the recorder like the Drizzle repository. No locks: the double runs one command at a time.
 */
export class InMemoryCustomerRepository implements CustomerRepository {
  readonly rows = new Map<string, CustomerSnapshot>();

  constructor(private readonly recorder: DomainEventRecorder) {}

  /** The locks taken, in order: what a test checks the lock order with. */
  readonly locks: string[] = [];

  lockAccount(auth0UserId: string): Promise<void> {
    this.locks.push(`account:${auth0UserId}`);
    return Promise.resolve();
  }

  lockEmails(emails: readonly string[]): Promise<void> {
    for (const email of [...new Set(emails)].sort()) this.locks.push(`email:${email}`);
    return Promise.resolve();
  }

  emailOf(auth0UserId: string): Promise<string | null> {
    const row = [...this.rows.values()].find((r) => r.auth0UserId === auth0UserId);
    return Promise.resolve(row?.email ?? null);
  }

  findByAuth0UserId(auth0UserId: string): Promise<Customer | null> {
    return this.find((row) => row.auth0UserId === auth0UserId);
  }

  findByEmail(email: string): Promise<Customer | null> {
    return this.find((row) => row.email === email);
  }

  findPendingSince(cutoff: Date, limit: number): Promise<Customer[]> {
    return Promise.resolve(
      [...this.rows.values()]
        .map((row) => Customer.restore(row))
        .filter((customer) => customer.isPendingSince(cutoff))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
        .slice(0, limit),
    );
  }

  save(customer: Customer): Promise<void> {
    const events = customer.pullEvents();
    if (customer.isDeleted) {
      this.rows.delete(customer.id);
    } else {
      this.rows.set(customer.id, {
        id: customer.id,
        version: customer.version,
        email: customer.email,
        status: customer.status,
        auth0UserId: customer.auth0UserId,
        emailVerified: customer.emailVerified,
        createdAt: customer.createdAt,
        activatedAt: customer.activatedAt,
      });
    }
    this.recorder.record(events);
    return Promise.resolve();
  }

  private find(match: (row: CustomerSnapshot) => boolean): Promise<Customer | null> {
    const row = [...this.rows.values()].find(match);
    return Promise.resolve(row === undefined ? null : Customer.restore(row));
  }
}
