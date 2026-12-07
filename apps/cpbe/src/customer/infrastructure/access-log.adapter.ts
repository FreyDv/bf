import { Inject, Injectable } from '@nestjs/common';
import { eq, lt, sql } from 'drizzle-orm';
import { DATABASE, type Database } from '@bf/database';
import type { AccessLog, AccessLogEntry } from '../application/ports/access-log.port.js';
import { customerAccessEvent } from './customer.persistence-model.js';

/** The access log in Postgres (`customer_access_event`); `received_at` is the database's time of the insert. */
@Injectable()
export class DrizzleAccessLog implements AccessLog {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async has(eventId: string): Promise<boolean> {
    await this.database.executor.execute(
      sql`select pg_advisory_xact_lock(hashtextextended(${`customer_access_event:${eventId}`}, 0))`,
    );
    const rows = await this.database.executor
      .select({ eventId: customerAccessEvent.eventId })
      .from(customerAccessEvent)
      .where(eq(customerAccessEvent.eventId, eventId))
      .limit(1);
    return rows.length > 0;
  }

  async append(entry: AccessLogEntry): Promise<void> {
    await this.database.executor.insert(customerAccessEvent).values(entry);
  }

  async removeOf(customerId: string): Promise<void> {
    await this.database.executor
      .delete(customerAccessEvent)
      .where(eq(customerAccessEvent.customerId, customerId));
  }

  async removeOccurredBefore(cutoff: Date): Promise<void> {
    await this.database.executor
      .delete(customerAccessEvent)
      .where(lt(customerAccessEvent.occurredAt, cutoff));
  }
}
