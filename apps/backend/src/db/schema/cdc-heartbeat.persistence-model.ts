// pair: database/schema/cdc-heartbeat.sql
// One row Debezium updates every minute (ADR-089 item 8, ADR-093 item 3), so the slot advances even when the
// application writes nothing; the migration inserts the row.
import { sql } from 'drizzle-orm';
import { check, pgTable, smallint, timestamp } from 'drizzle-orm/pg-core';

export const cdcHeartbeat = pgTable(
  'cdc_heartbeat',
  {
    id: smallint('id').primaryKey(),
    ts: timestamp('ts', { withTimezone: true }).notNull(),
  },
  (table) => [check('cdc_heartbeat_id_check', sql`${table.id} = 1`)],
);
