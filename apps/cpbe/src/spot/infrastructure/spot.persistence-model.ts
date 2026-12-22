// pair: database/schema/cpbe/spot.sql
// The tables of the spot module (specs/spot-lifecycle, Data contracts): the plates, their installations with the card,
// the card's photos and the creation keys. Shaped for the database (INF-5); the mapper builds the
// aggregate. The CHECKs repeat the `validate()` table and the Invariants, so a row written around the repository fails.
import { sql } from 'drizzle-orm';
import {
  bigint,
  check,
  doublePrecision,
  index,
  integer,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

/** The schema of the application tables; it already exists everywhere, no migration creates it (ADR-019 items 10, 11). */
const appSchema = pgSchema('app');

export const spot = appSchema.table(
  'spot',
  {
    id: uuid('id').primaryKey(),
    // A customer id, without a foreign key: modules do not share tables (DEP-5, Data contracts).
    ownerId: uuid('owner_id').notNull(),
    status: text('status').notNull(),
    printedAt: timestamp('printed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    // The aggregate version its events carry (ADR-020 items 7, 8); a save checks it (Algorithms 2).
    version: bigint('version', { mode: 'number' }).notNull(),
  },
  (table) => [
    check(
      'spot_status_check',
      sql`${table.status} in ('draft', 'printed', 'installed', 'pending_activation', 'active', 'inactive', 'removed', 'archived')`,
    ),
    // A draft has no print time; every state after it but the archive has one (the archive of a draft has none).
    check(
      'spot_printed_at_check',
      sql`(${table.status} <> 'draft' or ${table.printedAt} is null) and (${table.status} in ('draft', 'archived') or ${table.printedAt} is not null)`,
    ),
    check('spot_version_check', sql`${table.version} > 0`),
    // The owner's scope of every operator list (QRY-17).
    index('spot_owner_id_idx').on(table.ownerId),
  ],
);

export const spotInstallation = appSchema.table(
  'spot_installation',
  {
    id: uuid('id').primaryKey(),
    spotId: uuid('spot_id')
      .notNull()
      .references(() => spot.id),
    latitude: doublePrecision('latitude').notNull(),
    longitude: doublePrecision('longitude').notNull(),
    address: text('address'),
    installedAt: timestamp('installed_at', { withTimezone: true }).notNull(),
    removedAt: timestamp('removed_at', { withTimezone: true }),
    // The card lives in the installation's row: one to one, a table of its own would only add a join.
    name: text('name'),
    description: text('description'),
    findingInstructions: text('finding_instructions'),
  },
  (table) => [
    check('spot_installation_latitude_check', sql`${table.latitude} between -90 and 90`),
    check('spot_installation_longitude_check', sql`${table.longitude} between -180 and 180`),
    check(
      'spot_installation_removed_at_check',
      sql`${table.removedAt} is null or ${table.removedAt} >= ${table.installedAt}`,
    ),
    check('spot_installation_address_length_check', sql`char_length(${table.address}) <= 300`),
    check('spot_installation_name_length_check', sql`char_length(${table.name}) <= 120`),
    check(
      'spot_installation_description_length_check',
      sql`char_length(${table.description}) <= 4000`,
    ),
    check(
      'spot_installation_finding_instructions_length_check',
      sql`char_length(${table.findingInstructions}) <= 2000`,
    ),
    // At most one open installation per plate over its whole history (Invariants 2).
    uniqueIndex('spot_installation_open_uq')
      .on(table.spotId)
      .where(sql`${table.removedAt} is null`),
    // The foreign key of the relation filter and of the latest installation (QRY-11).
    index('spot_installation_spot_id_installed_at_idx').on(table.spotId, table.installedAt),
  ],
);

export const spotMedia = appSchema.table(
  'spot_media',
  {
    installationId: uuid('installation_id')
      .notNull()
      .references(() => spotInstallation.id),
    mediaId: uuid('media_id').notNull(),
    sortOrder: integer('sort_order').notNull(),
  },
  (table) => [
    primaryKey({ name: 'spot_media_pkey', columns: [table.installationId, table.mediaId] }),
    unique('spot_media_sort_order_uq').on(table.installationId, table.sortOrder),
    check('spot_media_sort_order_check', sql`${table.sortOrder} between 0 and 9`),
  ],
);

export const spotCreation = appSchema.table(
  'spot_creation',
  {
    actorId: uuid('actor_id').notNull(),
    requestId: uuid('request_id').notNull(),
    spotId: uuid('spot_id')
      .notNull()
      .unique()
      .references(() => spot.id),
  },
  (table) => [
    primaryKey({ name: 'spot_creation_pkey', columns: [table.actorId, table.requestId] }),
  ],
);

// Nothing writes here any more; the table stays until the next migration drops it, so the version still running during
// a rollout keeps working (ADR-019 item 2).
export const spotAudit = appSchema.table(
  'spot_audit',
  {
    spotId: uuid('spot_id')
      .notNull()
      .references(() => spot.id),
    version: bigint('version', { mode: 'number' }).notNull(),
    actorId: uuid('actor_id').notNull(),
    operation: text('operation').notNull(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    reason: text('reason'),
  },
  (table) => [
    primaryKey({ name: 'spot_audit_pkey', columns: [table.spotId, table.version] }),
    check('spot_audit_reason_length_check', sql`char_length(${table.reason}) <= 1000`),
  ],
);
