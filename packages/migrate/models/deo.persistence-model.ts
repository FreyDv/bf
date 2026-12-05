// pair: database/schema/platform/deo.sql
// The outbox of domain events (ADR-020, ADR-021 items 5-7): rows are only appended; Debezium routes each
// one to the stream BF under its subject (ADR-021 items 17-19). The application writes it, nothing reads it back.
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

/** The schema of the application tables; it already exists everywhere, no migration creates it (ADR-019 items 10, 11). */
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
