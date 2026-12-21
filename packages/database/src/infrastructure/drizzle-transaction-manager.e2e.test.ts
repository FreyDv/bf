import 'reflect-metadata';
import { readFileSync } from 'node:fs';
import { Global, Inject, Injectable, Module } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { sql } from 'drizzle-orm';
import {
  CommandBus,
  CommandBusModule,
  CommandHandlerFor,
  CommandMetadataFactory,
  DOMAIN_EVENT_RECORDER,
  OnDomainEvent,
} from '@bf/command-bus';
import {
  AggregateRoot,
  Command,
  err,
  ok,
  type CommandHandler,
  type CommandMetadata,
  type DomainEvent,
  type DomainEventHandler,
  type DomainEventRecorder,
  type JsonObject,
  type Result,
} from '@bf/kernel';
import { FixedClock, InMemoryLogger, SequentialIdGenerator } from '@bf/kernel/testing';
import { LOGGER, REQUEST_CONTEXT } from '@bf/logging';
import { newSchemaName, openTestSchema, type TestDatabase } from '@bf/test-db';
import { DatabaseModule } from '../database.module.js';
import { DATABASE } from '../database.tokens.js';
import { DatabaseConnection, type Database } from './database-connection.js';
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
  note: string;
}

class Item extends AggregateRoot<ItemProps> {
  protected get aggregateType(): string {
    return 'ITEM';
  }

  static create(id: string, name: string): Item {
    const item = new Item(id, { name, note: '' }, 0, true);
    item.record('ADDED', { name });
    return item;
  }

  static restore(id: string, name: string, version: number): Item {
    return new Item(id, { name, note: '' }, version, false);
  }

  name(): string {
    return this.props.name;
  }

  rename(name: string): void {
    this.change('name', name);
  }

  tag(): void {
    this.record('TAGGED');
  }

  protected state(): JsonObject {
    return { name: this.props.name, note: this.props.note };
  }
}

const ID = '00000000-0000-4000-8000-0000000000aa';
const OTHER = '00000000-0000-4000-8000-0000000000bb';
const metadata: CommandMetadata = {
  commandId: '00000000-0000-4000-8000-0000000000c1',
  correlationId: '00000000-0000-4000-8000-0000000000c2',
  causationId: null,
  userId: null,
  timestamp: new Date(0),
};

// What a repository does on save (ADR-020 item 8): pull the events, write the row, hand the events to the recorder.
async function save(database: Database, recorder: DomainEventRecorder, item: Item): Promise<void> {
  const events = item.pullEvents();
  await database.executor.execute(
    sql`insert into item (id, name, version) values (${item.id}, ${item.name()}, ${item.version})
        on conflict (id) do update set name = excluded.name, version = excluded.version`,
  );
  recorder.record(events);
}

let db: TestDatabase;

const outbox = async () =>
  (
    await db.pool.query<{
      subject: string;
      version: string;
      payload: JsonObject;
      causation_id: string;
    }>('select subject, version, payload, causation_id from deo order by seq')
  ).rows;
const items = async () =>
  (await db.pool.query<{ id: string }>('select id from item order by id')).rows.map((r) => r.id);

beforeAll(async () => {
  db = await openTestSchema({
    schema: newSchemaName('txdb'),
    ddl: [
      deoDdl,
      'create table item (id uuid primary key, name text not null, version bigint not null)',
    ],
  });
});

afterAll(async () => {
  await db.close();
});

beforeEach(async () => {
  await db.pool.query('truncate deo, item');
});

describe('DrizzleTransactionManager and OutboxRecorder on Postgres', () => {
  let connection: DatabaseConnection;
  let database: Database;
  let tm: DrizzleTransactionManager;
  let recorder: OutboxRecorder;

  beforeAll(() => {
    const storage = new TransactionStorage();
    connection = new DatabaseConnection(() => db.pool, storage);
    database = connection.asDatabase();
    recorder = new OutboxRecorder(storage, new SequentialIdGenerator(), new FixedClock());
    tm = new DrizzleTransactionManager(connection, storage, recorder);
  });

  it('commits on ok: the row and its outbox rows, state message first, stamped with the command', async () => {
    const result = await tm.execute(async () => {
      await save(database, recorder, Item.create(ID, 'a'));
      return ok(undefined);
    }, metadata);

    expect(result.isOk()).toBe(true);
    expect(await items()).toEqual([ID]);
    const rows = await outbox();
    expect(rows.map((r) => r.subject)).toEqual(['ITEM.CREATED.STATE', 'ITEM.CREATED.ADDED']);
    expect(rows[0]).toMatchObject({ version: '1', causation_id: metadata.commandId });
  });

  it('rolls back on err: no row and no outbox row, and the err comes back', async () => {
    const result = await tm.execute(async () => {
      await save(database, recorder, Item.create(ID, 'a'));
      return err('REFUSED');
    }, metadata);

    expect(result.isErr() && result.error).toBe('REFUSED');
    expect(await items()).toEqual([]);
    expect(await outbox()).toEqual([]);
  });

  it('rolls back on an exception and rethrows it', async () => {
    await expect(
      tm.execute(async () => {
        await save(database, recorder, Item.create(ID, 'a'));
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
      await save(database, recorder, item);
      item.rename('c');
      await save(database, recorder, item);
      return ok(undefined);
    }, metadata);

    const rows = await outbox();
    expect(rows.map((r) => r.subject)).toEqual(['ITEM.UPDATED.STATE']);
    expect(rows[0]?.payload).toMatchObject({ version: 3, changed: ['name'], state: { name: 'c' } });
  });

  it('creates then updates in one transaction: one CREATED state row with every field, CREATED business events', async () => {
    await tm.execute(async () => {
      const item = Item.create(ID, 'a');
      await save(database, recorder, item);
      item.rename('b');
      item.tag();
      await save(database, recorder, item);
      return ok(undefined);
    }, metadata);

    const rows = await outbox();
    expect(rows.map((r) => r.subject)).toEqual([
      'ITEM.CREATED.ADDED',
      'ITEM.CREATED.STATE',
      'ITEM.CREATED.TAGGED',
    ]);
    expect(rows[1]?.payload).toMatchObject({
      version: 2,
      changed: ['name', 'note'],
      state: { name: 'b', note: '' },
    });
  });

  it('keeps two commands running at once apart: each its own transaction and outbox rows', async () => {
    const second = { ...metadata, commandId: '00000000-0000-4000-8000-0000000000c3' };
    const [first, other] = await Promise.all([
      tm.execute(async () => {
        await save(database, recorder, Item.create(ID, 'a'));
        await database.executor.execute(sql`select pg_sleep(0.05)`);
        return ok(undefined);
      }, metadata),
      tm.execute(async () => {
        await save(database, recorder, Item.create(OTHER, 'b'));
        await database.executor.execute(sql`select pg_sleep(0.05)`);
        return err('REFUSED');
      }, second),
    ]);

    expect(first.isOk() && other.isErr()).toBe(true);
    expect(await items()).toEqual([ID]);
    const rows = await outbox();
    expect(rows.map((r) => r.subject)).toEqual(['ITEM.CREATED.STATE', 'ITEM.CREATED.ADDED']);
    expect(new Set(rows.map((r) => r.causation_id))).toEqual(new Set([metadata.commandId]));
  });

  it('closes the transaction after COMMIT: a late continuation sees the pool and may run a command', async () => {
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let late: Promise<Result<number, never>> | undefined;
    await tm.execute(() => {
      late = gate.then(() => {
        expect(database.executor).toBe(connection.root);
        expect(() => recorder.record([])).toThrow(/inside a transaction/);
        return tm.execute(() => Promise.resolve(ok(2)), metadata);
      });
      return Promise.resolve(ok(undefined));
    }, metadata);
    release();

    const result = await late!;
    expect(result.isOk() && result.value).toBe(2);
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

// The whole pipeline as a backend wires it: DatabaseModule and CommandBusModule, a handler and an in-process reaction.
class AddItem extends Command<void> {
  constructor(
    metadata: CommandMetadata,
    readonly id: string,
  ) {
    super(metadata);
  }
}

@Injectable()
@CommandHandlerFor(AddItem)
class AddItemHandler implements CommandHandler<AddItem> {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(DOMAIN_EVENT_RECORDER) private readonly recorder: DomainEventRecorder,
  ) {}

  async execute(command: AddItem): Promise<Result<void, never>> {
    await save(this.database, this.recorder, Item.create(command.id, 'a'));
    return ok(undefined);
  }
}

@Injectable()
@OnDomainEvent('ITEM', 'ADDED')
class OnItemAdded implements DomainEventHandler {
  mode: 'save' | 'dispatch' = 'save';

  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(DOMAIN_EVENT_RECORDER) private readonly recorder: DomainEventRecorder,
    private readonly bus: CommandBus,
    private readonly metadata: CommandMetadataFactory,
  ) {}

  async handle(event: DomainEvent): Promise<void> {
    if (event.aggregateId !== ID) return;
    if (this.mode === 'dispatch') {
      await this.bus.execute(new AddItem(this.metadata.create(), OTHER));
      return;
    }
    const other = Item.create(OTHER, 'b');
    other.tag();
    await save(this.database, this.recorder, other);
  }
}

describe('the command pipeline on Postgres (DatabaseModule + CommandBusModule)', () => {
  let moduleRef: TestingModule;
  let bus: CommandBus;
  let factory: CommandMetadataFactory;
  let reaction: OnItemAdded;
  const savedSchema = process.env['DB_SCHEMA'];

  beforeAll(async () => {
    // DatabaseModule reads DB_* on first use; its search_path is this file's schema, where the outbox was created.
    process.env['DB_SCHEMA'] = db.schema;

    @Global()
    @Module({
      providers: [
        { provide: LOGGER, useValue: new InMemoryLogger() },
        {
          provide: REQUEST_CONTEXT,
          useValue: { correlationId: null, actorId: null, actorSource: null },
        },
      ],
      exports: [LOGGER, REQUEST_CONTEXT],
    })
    class LoggingStandIn {}

    moduleRef = await Test.createTestingModule({
      imports: [LoggingStandIn, DatabaseModule, CommandBusModule],
      providers: [AddItemHandler, OnItemAdded],
    }).compile();
    await moduleRef.init();
    bus = moduleRef.get(CommandBus);
    factory = moduleRef.get(CommandMetadataFactory);
    reaction = moduleRef.get(OnItemAdded);
  });

  afterAll(async () => {
    await moduleRef.close();
    if (savedSchema === undefined) delete process.env['DB_SCHEMA'];
    else process.env['DB_SCHEMA'] = savedSchema;
  });

  it('writes the events a reaction records to the outbox, in the command transaction', async () => {
    reaction.mode = 'save';
    const command = new AddItem(factory.create(), ID);
    const result = await bus.execute(command);

    expect(result.isOk()).toBe(true);
    expect(await items()).toEqual([ID, OTHER]);
    const rows = await outbox();
    expect(rows.map((r) => r.subject)).toEqual([
      'ITEM.CREATED.STATE',
      'ITEM.CREATED.ADDED',
      'ITEM.CREATED.STATE',
      'ITEM.CREATED.ADDED',
      'ITEM.CREATED.TAGGED',
    ]);
    expect(new Set(rows.map((r) => r.causation_id))).toEqual(new Set([command.metadata.commandId]));
  });

  it('rolls the whole command back when a reaction dispatches a command (APP-9)', async () => {
    reaction.mode = 'dispatch';
    await expect(bus.execute(new AddItem(factory.create(), ID))).rejects.toThrow(/APP-9/);

    expect(await items()).toEqual([]);
    expect(await outbox()).toEqual([]);
  });
});
