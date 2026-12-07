import { describe, expect, it } from 'vitest';
import { oneStateMessagePerAggregate, toDomainEvent, type AggregateEvent } from './domain-event.js';

const stamp = (n: number) => ({
  eventId: `e${n}`,
  occurredAt: new Date(0),
  correlationId: 'c',
  causationId: null,
  userId: null,
});

const state = (
  id: string,
  lifecycle: AggregateEvent['lifecycle'],
  version: number,
  changed: string[],
): AggregateEvent => ({
  aggregateType: 'ORDER',
  aggregateId: id,
  lifecycle,
  name: 'STATE',
  version,
  schemaVersion: 1,
  payload: { aggregate_id: id, version, changed, state: { v: version } },
});

const business = (id: string, version: number): AggregateEvent => ({
  aggregateType: 'ORDER',
  aggregateId: id,
  lifecycle: 'UPDATED',
  name: 'PAID',
  version,
  schemaVersion: 1,
  payload: { aggregate_id: id, version },
});

describe('toDomainEvent', () => {
  it('builds the subject <AGGREGATE>.<LIFECYCLE>.<EVENT> (ADR-020 item 11)', () => {
    expect(toDomainEvent(business('a', 1), stamp(1)).subject).toBe('ORDER.UPDATED.PAID');
  });
});

describe('oneStateMessagePerAggregate', () => {
  it('merges two saves into the last state message: latest state, every changed field', () => {
    const events = [
      toDomainEvent(state('a', 'UPDATED', 2, ['x']), stamp(1)),
      toDomainEvent(business('a', 2), stamp(2)),
      toDomainEvent(state('a', 'UPDATED', 3, ['y']), stamp(3)),
    ];
    const out = oneStateMessagePerAggregate(events);

    expect(out.map((e) => e.eventId)).toEqual(['e2', 'e3']);
    expect(out[1]?.payload).toMatchObject({ version: 3, changed: ['x', 'y'], state: { v: 3 } });
  });

  it('keeps CREATED for an aggregate created in the transaction, with every field of every save, and DELETED wins', () => {
    const created = oneStateMessagePerAggregate([
      toDomainEvent(state('a', 'CREATED', 1, ['x', 'y']), stamp(1)),
      toDomainEvent(state('a', 'UPDATED', 2, ['x']), stamp(2)),
    ]);
    expect(created.map((e) => e.subject)).toEqual(['ORDER.CREATED.STATE']);
    expect(created[0]?.payload).toMatchObject({ version: 2, changed: ['x', 'y'] });

    const deleted = oneStateMessagePerAggregate([
      toDomainEvent(state('a', 'CREATED', 1, ['x']), stamp(1)),
      toDomainEvent(state('a', 'DELETED', 2, []), stamp(2)),
    ]);
    expect(deleted.map((e) => e.subject)).toEqual(['ORDER.DELETED.STATE']);
  });

  it('keeps one state message per aggregate apart from another aggregate', () => {
    const out = oneStateMessagePerAggregate([
      toDomainEvent(state('a', 'UPDATED', 2, ['x']), stamp(1)),
      toDomainEvent(state('b', 'UPDATED', 7, ['y']), stamp(2)),
    ]);
    expect(out).toHaveLength(2);
  });

  it('labels a business event of a later save of a created aggregate CREATED, like its state message (ADR-020 item 12)', () => {
    const out = oneStateMessagePerAggregate([
      toDomainEvent(state('a', 'CREATED', 1, ['x']), stamp(1)),
      toDomainEvent(business('a', 2), stamp(2)),
      toDomainEvent(state('a', 'UPDATED', 2, ['x']), stamp(3)),
      toDomainEvent(business('b', 5), stamp(4)),
    ]);
    expect(out.map((e) => e.subject)).toEqual([
      'ORDER.CREATED.PAID',
      'ORDER.CREATED.STATE',
      'ORDER.UPDATED.PAID',
    ]);
    expect(out[0]?.lifecycle).toBe('CREATED');
  });
});
