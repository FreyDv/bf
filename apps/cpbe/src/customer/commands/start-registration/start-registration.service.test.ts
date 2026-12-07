import { describe, expect, it } from 'vitest';
import { inMemoryCustomerPorts } from '../../application/customer-ports.in-memory.js';
import { CustomerStatus } from '../../domain/customer.types.js';
import { StartRegistration } from './start-registration.command.js';
import { StartRegistrationService } from './start-registration.service.js';

const setup = () => {
  const ports = inMemoryCustomerPorts();
  const service = new StartRegistrationService(
    ports.customers,
    ports.blocklist,
    ports.clock,
    ports.ids,
  );
  const start = (email: string) =>
    ports.run(service, new StartRegistration(ports.metadata(), email));
  return { ...ports, start };
};

describe('StartRegistrationService', () => {
  it('creates a pending customer under the normalised email and commits one CREATED state message', async () => {
    const { start, customers, recorder } = setup();

    expect((await start(' A@X.io ')).isOk()).toBe(true);

    expect([...customers.rows.values()]).toMatchObject([
      { email: 'a@x.io', status: CustomerStatus.Pending, auth0UserId: null },
    ]);
    expect(recorder.committed.map((e) => e.subject)).toEqual(['CUSTOMER.CREATED.STATE']);
  });

  it('starts the same pending registration over instead of adding a row', async () => {
    const { start, customers, clock } = setup();
    await start('a@x.io');
    clock.advance(60_000);

    expect((await start('a@x.io')).isOk()).toBe(true);

    expect(customers.rows.size).toBe(1);
    expect([...customers.rows.values()][0]?.createdAt).toEqual(clock.now());
  });

  it('refuses an email an active customer holds, and writes nothing', async () => {
    const { start, customers, recorder, transactions } = setup();
    customers.rows.set('c1', {
      id: 'c1',
      version: 1,
      email: 'a@x.io',
      status: CustomerStatus.Active,
      auth0UserId: 'auth0|1',
      emailVerified: true,
      createdAt: new Date(0),
      activatedAt: new Date(0),
    });

    expect((await start('A@X.io '))._unsafeUnwrapErr().code).toBe('CUSTOMER.EMAIL_TAKEN');
    expect(customers.rows.size).toBe(1);
    expect(recorder.committed).toEqual([]);
    expect(transactions.rollbacks).toBe(1);
  });

  it('refuses a blocked domain but not its subdomain, and a blocked address', async () => {
    const { start, blocklist } = setup();
    blocklist.entries.push(
      { kind: 'domain', value: 'spam.io' },
      { kind: 'address', value: 'c@x.io' },
    );

    expect((await start('b@spam.io'))._unsafeUnwrapErr().code).toBe('CUSTOMER.EMAIL_BLOCKED');
    expect((await start('c@x.io'))._unsafeUnwrapErr().code).toBe('CUSTOMER.EMAIL_BLOCKED');
    expect((await start('b@sub.spam.io')).isOk()).toBe(true);
  });

  it('refuses an email the domain rule cannot read with CUSTOMER.EMAIL_INVALID', async () => {
    const { start } = setup();
    expect((await start('a@'))._unsafeUnwrapErr().code).toBe('CUSTOMER.EMAIL_INVALID');
  });
});
