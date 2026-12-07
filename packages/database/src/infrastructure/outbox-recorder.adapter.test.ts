import { describe, expect, it } from 'vitest';
import { FixedClock, InMemoryLogger, SequentialIdGenerator } from '@bf/kernel/testing';
import type { DatabaseExecutor } from './database-executor.js';
import { DatabaseConnection } from './database-connection.js';
import { createPool, POOL_LIMITS } from './pool.js';
import { OutboxRecorder } from './outbox-recorder.adapter.js';
import { TransactionStorage } from './transaction-storage.js';

const event = {
  aggregateType: 'ORDER',
  aggregateId: '00000000-0000-4000-8000-0000000000aa',
  lifecycle: 'CREATED' as const,
  name: 'PLACED',
  version: 1,
  schemaVersion: 1,
  payload: {},
};

const metadata = {
  commandId: '00000000-0000-4000-8000-0000000000c1',
  correlationId: '00000000-0000-4000-8000-0000000000c2',
  causationId: null,
  userId: null,
  timestamp: new Date(0),
};

describe('OutboxRecorder', () => {
  it('refuses to record outside a transaction (ADR-020)', () => {
    const recorder = new OutboxRecorder(
      new TransactionStorage(),
      new SequentialIdGenerator(),
      new FixedClock(),
    );
    expect(() => recorder.record([event])).toThrow(/inside a transaction/);
    expect(recorder.takeUnpublished()).toEqual([]);
  });

  it('stamps an event with a new id, the clock and the command metadata, and hands it over once', async () => {
    const storage = new TransactionStorage();
    const recorder = new OutboxRecorder(
      storage,
      new SequentialIdGenerator(),
      new FixedClock(new Date(5)),
    );
    const store = { tx: {} as DatabaseExecutor, metadata, events: [], published: 0, open: true };

    await storage.run(store, () => {
      recorder.record([event]);
      const [stamped] = recorder.takeUnpublished();
      expect(stamped).toMatchObject({
        eventId: '00000000-0000-4000-8000-000000000001',
        subject: 'ORDER.CREATED.PLACED',
        occurredAt: new Date(5),
        correlationId: metadata.correlationId,
        causationId: metadata.commandId,
      });
      expect(recorder.takeUnpublished()).toEqual([]);
      return Promise.resolve();
    });
  });
});

describe('DatabaseConnection', () => {
  it('creates no pool until the database is first used', () => {
    let created = 0;
    const connection = new DatabaseConnection(() => {
      created += 1;
      throw new Error('no database here');
    }, new TransactionStorage());

    expect(created).toBe(0);
    expect(() => connection.root).toThrow('no database here');
  });

  it('gives the DATABASE token only the executor, never the pool (no write outside the command transaction)', () => {
    const connection = new DatabaseConnection(() => {
      throw new Error('unused');
    }, new TransactionStorage());
    const database = connection.asDatabase();

    expect(Object.keys(database)).toEqual(['executor']);
    expect('root' in database).toBe(false);
    expect(Object.isFrozen(database)).toBe(true);
  });

  it('sees no transaction in a closed store (after COMMIT or ROLLBACK)', async () => {
    const storage = new TransactionStorage();
    const store = { tx: {} as DatabaseExecutor, metadata, events: [], published: 0, open: true };
    await storage.run(store, () => {
      expect(storage.current()).toBe(store);
      store.open = false;
      expect(storage.current()).toBeUndefined();
      return Promise.resolve();
    });
  });
});

describe('createPool', () => {
  const env = {
    DB_HOST: '127.0.0.1',
    DB_PORT: '5432',
    DB_NAME: 'mal_test',
    DB_SCHEMA: 'app',
    DB_SSL_MODE: 'disable',
    DB_USER: 'doadmin',
    DB_PASSWORD: 'unused',
  };

  it('logs an idle client error through the Logger port instead of ending the process (ADR-016)', async () => {
    const logger = new InMemoryLogger();
    const pool = createPool(env, logger);

    expect(() => pool.emit('error', new Error('connection terminated'))).not.toThrow();
    expect(logger.entries).toMatchObject([
      { level: 'error', fields: { code: 'DATABASE.IDLE_CLIENT_FAILED' } },
    ]);
    await pool.end();
  });

  it('caps the connections of one pod and hands idle ones back (ADR-018 item 7)', async () => {
    const pool = createPool(env, new InMemoryLogger());
    expect(pool.options).toMatchObject({
      max: POOL_LIMITS.max,
      idleTimeoutMillis: POOL_LIMITS.idleTimeoutMillis,
    });
    expect(POOL_LIMITS).toEqual({ max: 5, idleTimeoutMillis: 30_000 });
    await pool.end();
  });
});
