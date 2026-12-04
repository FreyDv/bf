// pair: database/schema/deo.sql
// The outbox of domain events (ADR-025, ADR-089 item 4, ADR-093 item 2): rows are only appended; Debezium routes each
// one to the stream BF under its subject (ADR-089 items 6-7). The application writes it, nothing reads it back.
import { sql } from 'drizzle-orm';
import {
  bigint,
  bigserial,
  check,
  integer,
  jsonb,
  pgSchema,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

/** The schema of the application tables; it already exists everywhere, no migration creates it (ADR-092 item 3). */
export const appSchema = pgSchema('app');

export const deo = appSchema.table(
  'deo',
  {
    seq: bigserial('seq', { mode: 'bigint' }).primaryKey(),
    eventId: uuid('event_id').notNull().unique(),
    aggregateType: text('aggregate_type').notNull(),
    aggregateId: uuid('aggregate_id').notNull(),
    subject: text('subject').notNull(),
    version: bigint('version', { mode: 'bigint' }).notNull(),
    schemaVersion: integer('schema_version').notNull(),
    payload: jsonb('payload').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    correlationId: uuid('correlation_id').notNull(),
    causationId: uuid('causation_id'),
    userId: uuid('user_id'),
  },
  (table) => [
    check(
      'deo_subject_check',
      sql`${table.subject} ~ '^[A-Z][A-Z0-9_]*\\.(CREATED|UPDATED|DELETED)\\.[A-Z][A-Z0-9_]*$'`,
    ),
  ],
);
