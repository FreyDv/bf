// pair: database/schema/cpbe/customer.sql
// The tables of the customer module (specs/customer-access, Data contracts): the customers, their access log and the
// stop list the owner fills by hand. Shaped for the database (INF-5); the mapper turns a row into the aggregate.
import { sql } from 'drizzle-orm';
import {
  bigint,
  boolean,
  check,
  index,
  inet,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/** The schema of the application tables; it already exists everywhere, no migration creates it (ADR-019 items 10, 11). */
const appSchema = pgSchema('app');

export const customer = appSchema.table(
  'customer',
  {
    id: uuid('id').primaryKey(),
    email: text('email').notNull().unique(),
    status: text('status').notNull(),
    auth0UserId: text('auth0_user_id').unique(),
    emailVerified: boolean('email_verified').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    activatedAt: timestamp('activated_at', { withTimezone: true }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    // The aggregate version its events carry (ADR-020 items 7, 8); a save checks it, so a lost update fails loudly.
    version: bigint('version', { mode: 'number' }).notNull(),
  },
  (table) => [
    check('customer_email_length_check', sql`char_length(${table.email}) <= 254`),
    check('customer_status_check', sql`${table.status} in ('pending', 'active')`),
    check(
      'customer_auth0_user_id_check',
      sql`(${table.status} = 'pending') = (${table.auth0UserId} is null)`,
    ),
    check(
      'customer_activated_at_check',
      sql`(${table.status} = 'pending') = (${table.activatedAt} is null)`,
    ),
    // Every accepted login looks for abandoned registrations (specs/customer-access, Algorithms 6).
    index('customer_pending_created_at_idx')
      .on(table.createdAt)
      .where(sql`${table.status} = 'pending'`),
  ],
);

export const customerAccessEvent = appSchema.table(
  'customer_access_event',
  {
    eventId: uuid('event_id').primaryKey(),
    customerId: uuid('customer_id')
      .notNull()
      .references(() => customer.id),
    kind: text('kind').notNull(),
    auth0UserId: text('auth0_user_id').notNull(),
    email: text('email').notNull(),
    connection: text('connection').notNull(),
    ip: inet('ip'),
    userAgent: text('user_agent'),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    receivedAt: timestamp('received_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    check('customer_access_event_kind_check', sql`${table.kind} in ('registration', 'login')`),
    check(
      'customer_access_event_user_agent_length_check',
      sql`char_length(${table.userAgent}) <= 512`,
    ),
    index('customer_access_event_customer_id_idx').on(table.customerId),
    index('customer_access_event_occurred_at_idx').on(table.occurredAt),
  ],
);

export const emailBlocklist = appSchema.table(
  'email_blocklist',
  {
    value: text('value').notNull(),
    kind: text('kind').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: 'email_blocklist_pkey', columns: [table.value] }),
    check('email_blocklist_kind_check', sql`${table.kind} in ('address', 'domain')`),
    check('email_blocklist_value_lower_check', sql`${table.value} = lower(${table.value})`),
  ],
);
