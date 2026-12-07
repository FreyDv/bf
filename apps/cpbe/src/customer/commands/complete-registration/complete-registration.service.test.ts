import { describe, expect, it } from 'vitest';
import { inMemoryCustomerPorts } from '../../application/customer-ports.in-memory.js';
import { CustomerStatus } from '../../domain/customer.types.js';
import { CompleteRegistration } from './complete-registration.command.js';
import { CompleteRegistrationService } from './complete-registration.service.js';

const OCCURRED = new Date('2026-12-06T11:59:00.000Z');
const E1 = '11111111-1111-4111-8111-111111111111';

const setup = () => {
  const ports = inMemoryCustomerPorts();
  const service = new CompleteRegistrationService(
    ports.customers,
    ports.blocklist,
    ports.accessLog,
    ports.clock,
    ports.ids,
  );
  const complete = (sub: string, email: string, eventId = E1) =>
    ports.run(
      service,
      new CompleteRegistration(
        ports.metadata(),
        eventId,
        sub,
        email,
        'Username-Password-Authentication',
        OCCURRED,
      ),
    );
  const pending = (email: string) =>
    ports.customers.rows.set('p1', {
      id: 'p1',
      version: 1,
      email,
      status: CustomerStatus.Pending,
      auth0UserId: null,
      emailVerified: false,
      createdAt: new Date(0),
      activatedAt: null,
    });
  return { ...ports, complete, pending };
};

describe('CompleteRegistrationService', () => {
  it('activates the pending customer and logs one registration', async () => {
    const { complete, pending, customers, accessLog, recorder } = setup();
    pending('a@x.io');

    expect((await complete('auth0|1', 'a@x.io')).isOk()).toBe(true);

    expect(customers.rows.get('p1')).toMatchObject({
      status: CustomerStatus.Active,
      auth0UserId: 'auth0|1',
    });
    expect(accessLog.entries).toMatchObject([
      { eventId: E1, customerId: 'p1', kind: 'registration', ip: null, userAgent: null },
    ]);
    expect(recorder.committed.map((e) => e.subject)).toEqual([
      'CUSTOMER.UPDATED.STATE',
      'CUSTOMER.UPDATED.ACTIVATED',
    ]);
  });

  it('activates a pending customer whose email was blocked after it was approved', async () => {
    const { complete, pending, blocklist } = setup();
    pending('a@x.io');
    blocklist.entries.push({ kind: 'domain', value: 'x.io' });

    expect((await complete('auth0|1', 'a@x.io')).isOk()).toBe(true);
  });

  it('creates an active customer when no pending one exists, after the checks', async () => {
    const { complete, customers, accessLog, recorder } = setup();

    expect((await complete('auth0|9', 'l@x.io')).isOk()).toBe(true);

    expect([...customers.rows.values()]).toMatchObject([
      { email: 'l@x.io', status: CustomerStatus.Active, auth0UserId: 'auth0|9' },
    ]);
    expect(accessLog.entries).toHaveLength(1);
    expect(recorder.committed.map((e) => e.subject)).toEqual([
      'CUSTOMER.CREATED.STATE',
      'CUSTOMER.CREATED.ACTIVATED',
    ]);
  });

  it('changes nothing when the customer is already active (the login came first)', async () => {
    const { complete, pending, accessLog, recorder } = setup();
    pending('a@x.io');
    await complete('auth0|1', 'a@x.io');
    const committed = recorder.committed.length;

    expect(
      (await complete('auth0|1', 'a@x.io', '22222222-2222-4222-8222-222222222222')).isOk(),
    ).toBe(true);

    expect(accessLog.entries).toHaveLength(1);
    expect(recorder.committed).toHaveLength(committed);
  });

  it('changes nothing on a repeat of the same event', async () => {
    const { complete, pending, accessLog, customers } = setup();
    pending('a@x.io');
    await complete('auth0|1', 'a@x.io');
    customers.rows.clear();

    expect((await complete('auth0|1', 'a@x.io')).isOk()).toBe(true);
    expect(customers.rows.size).toBe(0);
    expect(accessLog.entries).toHaveLength(1);
  });

  it('refuses an email another active customer holds, and a blocked one when nothing is pending', async () => {
    const { complete, blocklist } = setup();
    await complete('auth0|1', 'a@x.io');

    expect(
      (
        await complete('google-oauth2|7', 'a@x.io', '33333333-3333-4333-8333-333333333333')
      )._unsafeUnwrapErr().code,
    ).toBe('CUSTOMER.EMAIL_TAKEN');

    blocklist.entries.push({ kind: 'address', value: 'b@x.io' });
    expect(
      (
        await complete('auth0|2', 'b@x.io', '44444444-4444-4444-8444-444444444444')
      )._unsafeUnwrapErr().code,
    ).toBe('CUSTOMER.EMAIL_BLOCKED');
  });
});
