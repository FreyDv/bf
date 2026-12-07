import { describe, expect, it } from 'vitest';
import { err, ok } from '../result.js';
import type { CommandMetadata } from '../command.js';
import { FixedClock } from './fixed-clock.js';
import {
  InMemoryDomainEventRecorder,
  InMemoryTransactionManager,
} from './in-memory-transaction.js';
import { SequentialIdGenerator } from './sequential-id-generator.js';

const metadata: CommandMetadata = {
  commandId: 'cmd',
  correlationId: 'corr',
  causationId: null,
  userId: null,
  timestamp: new Date(0),
};

const event = {
  aggregateType: 'ORDER',
  aggregateId: 'a',
  lifecycle: 'CREATED' as const,
  name: 'PLACED',
  version: 1,
  schemaVersion: 1,
  payload: {},
};

function setup() {
  const recorder = new InMemoryDomainEventRecorder(new SequentialIdGenerator(), new FixedClock());
  return { recorder, tm: new InMemoryTransactionManager(recorder) };
}

describe('InMemoryTransactionManager with InMemoryDomainEventRecorder', () => {
  it('commits the recorded events on ok, stamped with the command metadata', async () => {
    const { recorder, tm } = setup();
    await tm.execute(() => {
      recorder.record([event]);
      return Promise.resolve(ok(undefined));
    }, metadata);

    expect(recorder.committed).toHaveLength(1);
    expect(recorder.committed[0]).toMatchObject({
      subject: 'ORDER.CREATED.PLACED',
      correlationId: 'corr',
      causationId: 'cmd',
    });
    expect(tm.commits).toBe(1);
  });

  it('drops the events on err and on an exception', async () => {
    const { recorder, tm } = setup();
    await tm.execute(() => {
      recorder.record([event]);
      return Promise.resolve(err('no'));
    }, metadata);
    await expect(
      tm.execute(() => {
        recorder.record([event]);
        return Promise.reject(new Error('boom'));
      }, metadata),
    ).rejects.toThrow('boom');

    expect(recorder.committed).toEqual([]);
    expect(tm.rollbacks).toBe(2);
  });

  it('refuses a command inside an open transaction (APP-9) and a record outside one', async () => {
    const { recorder, tm } = setup();
    await expect(
      tm.execute(() => tm.execute(() => Promise.resolve(ok(1)), metadata), metadata),
    ).rejects.toThrow(/APP-9/);
    expect(() => recorder.record([event])).toThrow(/inside a transaction/);
  });

  it('hands each event to takeUnpublished once', async () => {
    const { recorder, tm } = setup();
    await tm.execute(() => {
      recorder.record([event]);
      expect(recorder.takeUnpublished()).toHaveLength(1);
      expect(recorder.takeUnpublished()).toHaveLength(0);
      return Promise.resolve(ok(undefined));
    }, metadata);
  });
});
