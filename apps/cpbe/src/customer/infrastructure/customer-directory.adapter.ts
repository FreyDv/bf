import { Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { DATABASE, type Database } from '@bf/database';
import type { CustomerDirectory } from '../application/ports/customer-directory.port.js';
import { CustomerStatus } from '../domain/customer.types.js';
import { customer } from './customer.persistence-model.js';

/** CustomerDirectory in Postgres: a plain read, no row lock (it runs on every tRPC request). */
@Injectable()
export class DrizzleCustomerDirectory implements CustomerDirectory {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async activeIdOf(auth0UserId: string): Promise<string | null> {
    const [row] = await this.database.executor
      .select({ id: customer.id })
      .from(customer)
      .where(
        and(eq(customer.auth0UserId, auth0UserId), eq(customer.status, CustomerStatus.Active)),
      );
    return row?.id ?? null;
  }
}
