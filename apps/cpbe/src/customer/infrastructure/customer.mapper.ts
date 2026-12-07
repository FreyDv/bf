import { Customer } from '../domain/customer.aggregate.js';
import { CustomerStatus } from '../domain/customer.types.js';
import type { customer } from './customer.persistence-model.js';

type CustomerRow = typeof customer.$inferSelect;
type CustomerInsert = typeof customer.$inferInsert;

const STATUSES = new Set<string>(Object.values(CustomerStatus));

/** Row to aggregate and back (INF-5). A row is not trusted (VAL-4): an unknown status fails here, a broken pair in restore. */
export const CustomerMapper = {
  toDomain(row: CustomerRow): Customer {
    if (!STATUSES.has(row.status)) {
      throw new Error(`customer ${row.id}: unknown status in the database`);
    }
    return Customer.restore({
      id: row.id,
      version: row.version,
      email: row.email,
      status: row.status as CustomerStatus,
      auth0UserId: row.auth0UserId,
      emailVerified: row.emailVerified,
      createdAt: row.createdAt,
      activatedAt: row.activatedAt,
    });
  },

  /** The columns of a save; `version` is the one the pulled events carry, `updatedAt` the time of the write. */
  toPersistence(aggregate: Customer, updatedAt: Date): CustomerInsert {
    return {
      id: aggregate.id,
      email: aggregate.email,
      status: aggregate.status,
      auth0UserId: aggregate.auth0UserId,
      emailVerified: aggregate.emailVerified,
      createdAt: aggregate.createdAt,
      activatedAt: aggregate.activatedAt,
      updatedAt,
      version: aggregate.version,
    };
  },
};
