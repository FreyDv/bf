import { Inject, Injectable } from '@nestjs/common';
import { and, asc, eq, lt, sql } from 'drizzle-orm';
import { CLOCK, DOMAIN_EVENT_RECORDER } from '@bf/command-bus';
import { DATABASE, type Database } from '@bf/database';
import type { Clock, DomainEventRecorder } from '@bf/kernel';
import type { CustomerRepository } from '../application/ports/customer.repository.port.js';
import type { Customer } from '../domain/customer.aggregate.js';
import { CustomerStatus } from '../domain/customer.types.js';
import { CustomerMapper } from './customer.mapper.js';
import { customer } from './customer.persistence-model.js';

/**
 * The customers in Postgres (INF-4). The locks of the port are transaction-scoped advisory locks on the account and on
 * each email, so two calls for the same account or address - including one whose row does not exist yet - decide one
 * after the other (specs/customer-access, Algorithms 3, 4; Edge cases); a found row is also locked. A save checks the
 * version.
 */
@Injectable()
export class DrizzleCustomerRepository implements CustomerRepository {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(DOMAIN_EVENT_RECORDER) private readonly recorder: DomainEventRecorder,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  async lockAccount(auth0UserId: string): Promise<void> {
    await this.lock(`customer.auth0_user_id:${auth0UserId}`);
  }

  async lockEmails(emails: readonly string[]): Promise<void> {
    for (const email of [...new Set(emails)].sort()) await this.lock(`customer.email:${email}`);
  }

  async emailOf(auth0UserId: string): Promise<string | null> {
    const [row] = await this.database.executor
      .select({ email: customer.email })
      .from(customer)
      .where(eq(customer.auth0UserId, auth0UserId));
    return row?.email ?? null;
  }

  findByAuth0UserId(auth0UserId: string): Promise<Customer | null> {
    return this.findOne(eq(customer.auth0UserId, auth0UserId));
  }

  findByEmail(email: string): Promise<Customer | null> {
    return this.findOne(eq(customer.email, email));
  }

  async findPendingSince(cutoff: Date, limit: number): Promise<Customer[]> {
    // SKIP LOCKED: a row another transaction holds is in use there (or being removed by it); waiting on it could
    // deadlock two logins that clean up at once.
    const rows = await this.database.executor
      .select()
      .from(customer)
      .where(and(eq(customer.status, CustomerStatus.Pending), lt(customer.createdAt, cutoff)))
      .orderBy(asc(customer.createdAt))
      .limit(limit)
      .for('update', { skipLocked: true });
    return rows.map((row) => CustomerMapper.toDomain(row));
  }

  async save(aggregate: Customer): Promise<void> {
    const stored = aggregate.version;
    const events = aggregate.pullEvents();
    if (events.length === 0) return;

    const executor = this.database.executor;
    if (aggregate.isDeleted) {
      const deleted = await executor
        .delete(customer)
        .where(and(eq(customer.id, aggregate.id), eq(customer.version, stored)))
        .returning({ id: customer.id });
      this.assertOne(deleted, aggregate.id);
    } else if (stored === 0) {
      await executor
        .insert(customer)
        .values(CustomerMapper.toPersistence(aggregate, this.clock.now()));
    } else {
      const updated = await executor
        .update(customer)
        .set(CustomerMapper.toPersistence(aggregate, this.clock.now()))
        .where(and(eq(customer.id, aggregate.id), eq(customer.version, stored)))
        .returning({ id: customer.id });
      this.assertOne(updated, aggregate.id);
    }
    this.recorder.record(events);
  }

  private async findOne(where: ReturnType<typeof eq>): Promise<Customer | null> {
    const [row] = await this.database.executor.select().from(customer).where(where).for('update');
    return row === undefined ? null : CustomerMapper.toDomain(row);
  }

  private async lock(key: string): Promise<void> {
    await this.database.executor.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${key}, 0))`,
    );
  }

  /** The row changed under the lock: a bug or a write outside the repository, never a business outcome (ERR-3). */
  private assertOne(rows: readonly unknown[], id: string): void {
    if (rows.length !== 1) throw new Error(`customer ${id}: stale version on save`);
  }
}
