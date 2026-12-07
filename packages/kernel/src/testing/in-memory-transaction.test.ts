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

  it('runs one command at a time: a second, concurrent command is refused (documented limitation)', async () => {
    const { tm } = setup();
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = tm.execute(async () => {
      await gate;
      return ok(1);
    }, metadata);

    await expect(tm.execute(() => Promise.resolve(ok(2)), metadata)).rejects.toThrow(
      /one command at a time/,
    );
    release();
    expect((await first).isOk()).toBe(true);
  });

  it('closes the transaction for a continuation that outlives its command', async () => {
    const { recorder, tm } = setup();
    let release = (): void => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let late: Promise<{ isOk(): boolean }> | undefined;
    await tm.execute(() => {
      late = gate.then(() => {
        expect(() => recorder.record([event])).toThrow(/inside a transaction/);
        return tm.execute(() => Promise.resolve(ok(2)), metadata);
      });
      return Promise.resolve(ok(undefined));
    }, metadata);
    release();

    expect((await late!).isOk()).toBe(true);
    expect(tm.commits).toBe(2);
  });
});
