import { describe, expect, it } from 'vitest';
import { inMemoryCustomerPorts } from '../../application/customer-ports.in-memory.js';
import type { CustomerSnapshot } from '../../domain/customer.aggregate.js';
import { CustomerStatus } from '../../domain/customer.types.js';
import { RecordLogin } from './record-login.command.js';
import { RecordLoginService } from './record-login.service.js';

const NOW = new Date('2026-12-06T12:00:00.000Z');
const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const E1 = '11111111-1111-4111-8111-111111111111';

const setup = () => {
  const ports = inMemoryCustomerPorts(NOW);
  const service = new RecordLoginService(
    ports.customers,
    ports.blocklist,
    ports.accessLog,
    ports.clock,
    ports.ids,
  );
  const login = (
    sub: string,
    email: string,
    options: { eventId?: string; verified?: boolean } = {},
  ) =>
    ports.run(
      service,
      new RecordLogin(
        ports.metadata(),
        options.eventId ?? E1,
        sub,
        email,
        options.verified ?? true,
        'google-oauth2',
        '203.0.113.7',
        'Mozilla/5.0',
        new Date(NOW.getTime() - 1000),
      ),
    );
  const store = (row: Partial<CustomerSnapshot> & { id: string; email: string }) =>
    ports.customers.rows.set(row.id, {
      version: 1,
      status: CustomerStatus.Active,
      auth0UserId: `auth0|${row.id}`,
      emailVerified: false,
      createdAt: new Date(0),
      activatedAt: new Date(0),
      ...row,
    });
  return { ...ports, login, store };
};

describe('RecordLoginService', () => {
  it('logs a login of an active customer, takes email_verified and records LOGGED_IN', async () => {
    const { login, store, accessLog, customers, recorder } = setup();
    store({ id: 'c1', email: 'a@x.io', auth0UserId: 'auth0|1' });

    expect((await login('auth0|1', 'a@x.io', { verified: true })).isOk()).toBe(true);

    expect(customers.rows.get('c1')?.emailVerified).toBe(true);
    expect(accessLog.entries).toMatchObject([
      { eventId: E1, kind: 'login', ip: '203.0.113.7', userAgent: 'Mozilla/5.0' },
    ]);
    expect(recorder.committed.map((e) => e.subject)).toEqual([
      'CUSTOMER.UPDATED.STATE',
      'CUSTOMER.UPDATED.LOGGED_IN',
    ]);
    expect(JSON.stringify(recorder.committed)).not.toMatch(/203\.0\.113\.7|Mozilla/);
  });

  it('completes a pending customer whose registration event never came: registration and login', async () => {
    const { login, store, accessLog, customers } = setup();
    store({
      id: 'p1',
      email: 'a@x.io',
      status: CustomerStatus.Pending,
      auth0UserId: null,
      activatedAt: null,
      createdAt: NOW,
    });

    expect((await login('auth0|1', 'a@x.io')).isOk()).toBe(true);

    expect(customers.rows.get('p1')?.status).toBe(CustomerStatus.Active);
    expect(accessLog.entries.map((e) => e.kind)).toEqual(['registration', 'login']);
    expect(accessLog.entries[0]?.eventId).not.toBe(E1);
  });

  it('creates a new social customer active at once: registration and login', async () => {
    const { login, customers, accessLog } = setup();

    expect((await login('google-oauth2|7', 'g@x.io')).isOk()).toBe(true);

    expect([...customers.rows.values()]).toMatchObject([
      { email: 'g@x.io', status: CustomerStatus.Active, auth0UserId: 'google-oauth2|7' },
    ]);
    expect(accessLog.entries.map((e) => e.kind)).toEqual(['registration', 'login']);
  });

  it('refuses a new social customer on a blocked domain, and a second account on a held email; nothing written', async () => {
    const { login, store, blocklist, customers, accessLog, recorder } = setup();
    blocklist.entries.push({ kind: 'domain', value: 'spam.io' });
    store({ id: 'c1', email: 'a@x.io', auth0UserId: 'auth0|1', emailVerified: true });

    expect((await login('google-oauth2|7', 'g@spam.io'))._unsafeUnwrapErr().code).toBe(
      'CUSTOMER.EMAIL_BLOCKED',
    );
    expect((await login('google-oauth2|7', 'a@x.io'))._unsafeUnwrapErr().code).toBe(
      'CUSTOMER.EMAIL_TAKEN',
    );
    expect(customers.rows.size).toBe(1);
    expect(accessLog.entries).toEqual([]);
    expect(recorder.committed).toEqual([]);
  });

  it('displaces an unverified holder of the email when the login brings it verified, with its record', async () => {
    const { login, store, customers, accessLog, recorder } = setup();
    store({ id: 'c1', email: 'a@x.io', auth0UserId: 'auth0|1', emailVerified: false });
    await accessLog.append({
      eventId: '55555555-5555-4555-8555-555555555555',
      customerId: 'c1',
      kind: 'login',
      auth0UserId: 'auth0|1',
      email: 'a@x.io',
      connection: 'Username-Password-Authentication',
      ip: null,
      userAgent: null,
      occurredAt: NOW,
    });

    expect((await login('google-oauth2|7', 'a@x.io', { verified: true })).isOk()).toBe(true);

    expect(customers.rows.has('c1')).toBe(false);
    expect([...customers.rows.values()]).toMatchObject([
      { email: 'a@x.io', auth0UserId: 'google-oauth2|7', emailVerified: true },
    ]);
    expect(accessLog.entries.map((e) => e.customerId)).not.toContain('c1');
    expect(recorder.committed.map((e) => e.subject)).toContain('CUSTOMER.DELETED.DISPLACED');
  });

  it('refuses as taken when the holder is verified or the login is not', async () => {
    const { login, store, customers } = setup();
    store({ id: 'c1', email: 'a@x.io', auth0UserId: 'auth0|1', emailVerified: true });
    store({ id: 'c2', email: 'b@x.io', auth0UserId: 'auth0|2', emailVerified: false });

    expect(
      (await login('google-oauth2|7', 'a@x.io', { verified: true }))._unsafeUnwrapErr().code,
    ).toBe('CUSTOMER.EMAIL_TAKEN');
    expect(
      (
        await login('google-oauth2|8', 'b@x.io', {
          verified: false,
          eventId: '66666666-6666-4666-8666-666666666666',
        })
      )._unsafeUnwrapErr().code,
    ).toBe('CUSTOMER.EMAIL_TAKEN');
    expect(customers.rows.size).toBe(2);
  });

  it('refuses the displaced account on its next login: its email now belongs to a verified customer', async () => {
    const { login, store } = setup();
    store({ id: 'c1', email: 'a@x.io', auth0UserId: 'auth0|1', emailVerified: false });
    await login('google-oauth2|7', 'a@x.io', { verified: true });

    expect(
      (
        await login('auth0|1', 'a@x.io', { eventId: '77777777-7777-4777-8777-777777777777' })
      )._unsafeUnwrapErr().code,
    ).toBe('CUSTOMER.EMAIL_TAKEN');
  });

  it('takes over a new email from Auth0 unless another active customer holds it', async () => {
    const { login, store, customers } = setup();
    store({ id: 'c1', email: 'a@x.io', auth0UserId: 'auth0|1' });
    store({ id: 'c2', email: 'b@x.io', auth0UserId: 'auth0|2', emailVerified: true });

    expect((await login('auth0|1', 'n@x.io')).isOk()).toBe(true);
    expect(customers.rows.get('c1')?.email).toBe('n@x.io');

    expect(
      (
        await login('auth0|1', 'b@x.io', { eventId: '22222222-2222-4222-8222-222222222222' })
      )._unsafeUnwrapErr().code,
    ).toBe('CUSTOMER.EMAIL_TAKEN');
    expect(customers.rows.get('c1')?.email).toBe('n@x.io');
  });

  it('removes a pending registration of the new email when an active customer takes the email over', async () => {
    const { login, store, customers } = setup();
    store({ id: 'c1', email: 'a@x.io', auth0UserId: 'auth0|1' });
    store({
      id: 'p1',
      email: 'n@x.io',
      status: CustomerStatus.Pending,
      auth0UserId: null,
      activatedAt: null,
      createdAt: NOW,
    });

    expect((await login('auth0|1', 'n@x.io')).isOk()).toBe(true);
    expect(customers.rows.has('p1')).toBe(false);
    expect(customers.rows.get('c1')?.email).toBe('n@x.io');
  });

  it('changes nothing on a repeat of the same event', async () => {
    const { login, store, accessLog, recorder } = setup();
    store({ id: 'c1', email: 'a@x.io', auth0UserId: 'auth0|1' });
    await login('auth0|1', 'a@x.io');
    const committed = recorder.committed.length;

    expect((await login('auth0|1', 'a@x.io')).isOk()).toBe(true);
    expect(accessLog.entries).toHaveLength(1);
    expect(recorder.committed).toHaveLength(committed);
  });

  it('removes access events older than 365 days and pending customers older than 24 hours', async () => {
    const { login, store, accessLog, customers } = setup();
    store({ id: 'c1', email: 'a@x.io', auth0UserId: 'auth0|1' });
    store({
      id: 'old',
      email: 'o@x.io',
      status: CustomerStatus.Pending,
      auth0UserId: null,
      activatedAt: null,
      createdAt: new Date(NOW.getTime() - 25 * HOUR),
    });
    store({
      id: 'new',
      email: 'y@x.io',
      status: CustomerStatus.Pending,
      auth0UserId: null,
      activatedAt: null,
      createdAt: new Date(NOW.getTime() - 23 * HOUR),
    });
    for (const [eventId, age] of [
      ['33333333-3333-4333-8333-333333333333', 366 * DAY],
      ['44444444-4444-4444-8444-444444444444', 364 * DAY],
    ] as const) {
      await accessLog.append({
        eventId,
        customerId: 'c1',
        kind: 'login',
        auth0UserId: 'auth0|1',
        email: 'a@x.io',
        connection: 'google-oauth2',
        ip: null,
        userAgent: null,
        occurredAt: new Date(NOW.getTime() - age),
      });
    }

    expect((await login('auth0|1', 'a@x.io')).isOk()).toBe(true);

    expect(accessLog.entries.map((e) => e.eventId)).toEqual([
      '44444444-4444-4444-8444-444444444444',
      E1,
    ]);
    expect(customers.rows.has('old')).toBe(false);
    expect(customers.rows.has('new')).toBe(true);
  });
});
