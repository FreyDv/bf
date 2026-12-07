import { describe, expect, it } from 'vitest';
import { AggregateRoot } from './aggregate-root.js';
import type { JsonObject } from './domain-event.js';

interface OrderProps {
  status: string;
  total: number;
}

class Order extends AggregateRoot<OrderProps> {
  protected get aggregateType(): string {
    return 'ORDER';
  }

  static place(id: string, total: number): Order {
    const order = new Order(id, { status: 'placed', total }, 0, true);
    order.record('PLACED', { total });
    return order;
  }

  static restore(id: string, props: OrderProps, version: number): Order {
    return new Order(id, props, version, false);
  }

  pay(): void {
    this.change('status', 'paid');
    this.record('PAID');
  }

  setTotal(total: number): void {
    this.change('total', total);
  }

  remove(): void {
    this.markDeleted();
  }

  protected override validate(): void {
    if (this.props.total < 0) throw new Error('an order total is never negative');
  }

  recordRaw(name: string, schemaVersion?: number): void {
    this.record(name, {}, schemaVersion);
  }

  protected state(): JsonObject {
    return { status: this.props.status, total: this.props.total };
  }
}

class BadType extends AggregateRoot<{ a: number }> {
  protected get aggregateType(): string {
    return 'order';
  }

  constructor() {
    super('x', { a: 1 }, 0, true);
  }

  protected state(): JsonObject {
    return {};
  }
}

const ID = '00000000-0000-4000-8000-000000000001';

describe('AggregateRoot', () => {
  it('creates: a CREATED state message with every state field, then the business event, version 1', () => {
    const order = Order.place(ID, 10);
    const events = order.pullEvents();

    expect(events.map((e) => `${e.lifecycle}.${e.name}`)).toEqual([
      'CREATED.STATE',
      'CREATED.PLACED',
    ]);
    expect(events[0]?.payload).toEqual({
      aggregate_id: ID,
      version: 1,
      changed: ['status', 'total'],
      state: { status: 'placed', total: 10 },
    });
    expect(events[1]?.payload).toEqual({ total: 10, aggregate_id: ID, version: 1 });
    expect(order.version).toBe(1);
  });

  it('puts each changed field into `changed` of an UPDATED state message and bumps the version once', () => {
    const order = Order.restore(ID, { status: 'placed', total: 10 }, 4);
    order.pay();
    order.setTotal(12);
    const [state, paid] = order.pullEvents();

    expect(state?.lifecycle).toBe('UPDATED');
    expect(state?.payload['changed']).toEqual(['status', 'total']);
    expect(state?.version).toBe(5);
    expect(paid?.name).toBe('PAID');
    expect(order.version).toBe(5);
  });

  it('changes nothing for an equal value and returns no events when nothing happened', () => {
    const order = Order.restore(ID, { status: 'placed', total: 10 }, 2);
    order.setTotal(10);

    expect(order.pullEvents()).toEqual([]);
    expect(order.version).toBe(2);
  });

  it('sends a business event without a state message when no field changed', () => {
    const order = Order.restore(ID, { status: 'placed', total: 10 }, 2);
    order.recordRaw('VIEWED');

    expect(order.pullEvents().map((e) => e.name)).toEqual(['VIEWED']);
    expect(order.version).toBe(3);
  });

  it('deletes: a DELETED state message with the last state; no change after it', () => {
    const order = Order.restore(ID, { status: 'paid', total: 10 }, 3);
    order.remove();

    expect(() => order.setTotal(1)).toThrow(/deleted/);
    const [state] = order.pullEvents();
    expect(state?.lifecycle).toBe('DELETED');
    expect(state?.payload['state']).toEqual({ status: 'paid', total: 10 });
  });

  it('empties the events once pulled', () => {
    const order = Order.place(ID, 10);
    order.pullEvents();

    expect(order.pullEvents()).toEqual([]);
  });

  it('refuses STATE, a name that is not an upper-case token and a schema version below 1 (ADR-020 item 12)', () => {
    const order = Order.restore(ID, { status: 'placed', total: 10 }, 1);

    expect(() => order.recordRaw('STATE')).toThrow(/STATE/);
    expect(() => order.recordRaw('paid')).toThrow(/token/);
    expect(() => order.recordRaw('A.B')).toThrow(/token/);
    expect(() => order.recordRaw('PAID', 0)).toThrow(/schema version/);
  });

  it('refuses an aggregate type that is not an upper-case token', () => {
    expect(() => new BadType().pullEvents()).toThrow(/aggregate type/);
  });

  it('runs validate() before the events of a save are pulled; an invalid aggregate yields nothing (DOM-E3)', () => {
    const order = Order.restore('o-1', { status: 'placed', total: 5 }, 3);
    order.setTotal(-1);

    expect(() => order.pullEvents()).toThrow('never negative');
    expect(order.version).toBe(3);
    order.setTotal(7);
    expect(order.pullEvents().map((e) => e.name)).toEqual(['STATE']);
  });
});
