import { readFileSync } from 'node:fs';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import { AggregateRoot, err, ok, type CommandMetadata, type JsonObject } from '@bf/kernel';
import { FixedClock, SequentialIdGenerator } from '@bf/kernel/testing';
import { newSchemaName, openTestSchema, type TestDatabase } from '@bf/test-db';
import { DatabaseConnection } from './database-connection.js';
import { DrizzleTransactionManager } from './drizzle-transaction-manager.adapter.js';
import { OutboxRecorder } from './outbox-recorder.adapter.js';
import { TransactionStorage } from './transaction-storage.js';

// The outbox DDL exactly as the platform migration creates it (ADR-021 item 5), placed in this file's own schema.
const migration = readFileSync(
  new URL('../../../migrate/migrations/0000_outbox_and_heartbeat.sql', import.meta.url),
  'utf8',
);
const deoDdl = migration
  .split('--> statement-breakpoint')
  .find((statement) => statement.includes('"app"."deo"'))!
  .replaceAll('"app".', '');

interface ItemProps {
  name: string;
}

class Item extends AggregateRoot<ItemProps> {
  protected get aggregateType(): string {
    return 'ITEM';
  }

  static create(id: string, name: string): Item {
    const item = new Item(id, { name }, 0, true);
    item.record('ADDED', { name });
    return item;
  }

  static restore(id: string, name: string, version: number): Item {
    return new Item(id, { name }, version, false);
  }

  name(): string {
    return this.props.name;
  }

  rename(name: string): void {
    this.change('name', name);
  }

  protected state(): JsonObject {
    return { name: this.props.name };
  }
}

const ID = '00000000-0000-4000-8000-0000000000aa';
const metadata: CommandMetadata = {
  commandId: '00000000-0000-4000-8000-0000000000c1',
  correlationId: '00000000-0000-4000-8000-0000000000c2',
  causationId: null,
  userId: null,
  timestamp: new Date(0),
};

describe('DrizzleTransactionManager and OutboxRecorder on Postgres', () => {
  let db: TestDatabase;
  let connection: DatabaseConnection;
  let tm: DrizzleTransactionManager;
  let recorder: OutboxRecorder;

  // What a repository does on save (ADR-020 item 8): write the row, then hand the pulled events to the recorder.
  async function save(item: Item): Promise<void> {
    const events = item.pullEvents();
    await connection.executor.execute(
      sql`insert into item (id, name, version) values (${item.id}, ${item.name()}, ${item.version})
          on conflict (id) do update set name = excluded.name, version = excluded.version`,
    );
    recorder.record(events);
  }

  const outbox = async () =>
    (
      await db.pool.query<{
        subject: string;
        version: string;
        payload: JsonObject;
        causation_id: string;
      }>('select subject, version, payload, causation_id from deo order by seq')
    ).rows;
  const items = async () => (await db.pool.query<{ id: string }>('select id from item')).rows;

  beforeAll(async () => {
    db = await openTestSchema({
      schema: newSchemaName('txdb'),
      ddl: [
        deoDdl,
        'create table item (id uuid primary key, name text not null, version bigint not null)',
      ],
    });
    const storage = new TransactionStorage();
    connection = new DatabaseConnection(() => db.pool, storage);
    recorder = new OutboxRecorder(storage, new SequentialIdGenerator(), new FixedClock());
    tm = new DrizzleTransactionManager(connection, storage, recorder);
  });

  afterAll(async () => {
    await db.close();
  });

  beforeEach(async () => {
    await db.pool.query('truncate deo, item');
  });

  it('commits on ok: the row and its outbox rows, state message first, stamped with the command', async () => {
    const result = await tm.execute(async () => {
      await save(Item.create(ID, 'a'));
      return ok(undefined);
    }, metadata);

    expect(result.isOk()).toBe(true);
    expect(await items()).toHaveLength(1);
    const rows = await outbox();
    expect(rows.map((r) => r.subject)).toEqual(['ITEM.CREATED.STATE', 'ITEM.CREATED.ADDED']);
    expect(rows[0]).toMatchObject({ version: '1', causation_id: metadata.commandId });
  });

  it('rolls back on err: no row and no outbox row, and the err comes back', async () => {
    const result = await tm.execute(async () => {
      await save(Item.create(ID, 'a'));
      return err('REFUSED');
    }, metadata);

    expect(result.isErr() && result.error).toBe('REFUSED');
    expect(await items()).toEqual([]);
    expect(await outbox()).toEqual([]);
  });

  it('rolls back on an exception and rethrows it', async () => {
    await expect(
      tm.execute(async () => {
        await save(Item.create(ID, 'a'));
        throw new Error('boom');
      }, metadata),
    ).rejects.toThrow('boom');

    expect(await items()).toEqual([]);
    expect(await outbox()).toEqual([]);
  });

  it('puts a changed field into `changed`, one state message for two saves in one transaction', async () => {
    await db.pool.query(`insert into item values ('${ID}', 'a', 1)`);
    await tm.execute(async () => {
      const item = Item.restore(ID, 'a', 1);
      item.rename('b');
      await save(item);
      item.rename('c');
      await save(item);
      return ok(undefined);
    }, metadata);

    const rows = await outbox();
    expect(rows.map((r) => r.subject)).toEqual(['ITEM.UPDATED.STATE']);
    expect(rows[0]?.payload).toMatchObject({ version: 3, changed: ['name'], state: { name: 'c' } });
  });

  it('refuses a command inside the transaction of another (APP-9)', async () => {
    await expect(
      tm.execute(() => tm.execute(() => Promise.resolve(ok(1)), metadata), metadata),
    ).rejects.toThrow(/APP-9/);
  });

  it('is refused by the subject CHECK of the outbox for a malformed subject', async () => {
    await expect(
      db.pool.query(
        `insert into deo (event_id, aggregate_type, aggregate_id, subject, version, schema_version, payload, occurred_at, correlation_id)
         values ('${metadata.commandId}', 'ITEM', '${ID}', 'item.updated.x', 1, 1, '{}', now(), '${metadata.correlationId}')`,
      ),
    ).rejects.toThrow(/deo_subject_check/);
  });
});
