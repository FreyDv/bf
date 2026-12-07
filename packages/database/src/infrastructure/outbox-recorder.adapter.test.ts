import { describe, expect, it } from 'vitest';
import { FixedClock, SequentialIdGenerator } from '@bf/kernel/testing';
import type { DatabaseExecutor } from './database-executor.js';
import { DatabaseConnection } from './database-connection.js';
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
    const store = { tx: {} as DatabaseExecutor, metadata, events: [], published: 0 };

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
});
