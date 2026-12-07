import { describe, expect, it } from 'vitest';
import { Customer } from './customer.aggregate.js';
import { CustomerStatus } from './customer.types.js';
import { Email } from './value-objects/email.value-object.js';

const ID = '00000000-0000-4000-8000-000000000001';
const T0 = new Date('2026-12-06T10:00:00.000Z');
const T1 = new Date('2026-12-06T11:00:00.000Z');
const email = (raw: string) => Email.create(raw)._unsafeUnwrap();
const facts = { connection: 'Username-Password-Authentication', occurredAt: T1 };

const pending = () => {
  const customer = Customer.startRegistration(ID, email('a@x.io'), T0);
  customer.pullEvents();
  return customer;
};

describe('Customer', () => {
  it('starts a registration as pending, without an Auth0 id, and says so in a CREATED state message', () => {
    const customer = Customer.startRegistration(ID, email(' A@X.io '), T0);

    expect(customer.status).toBe(CustomerStatus.Pending);
    expect(customer.email).toBe('a@x.io');
    expect(customer.auth0UserId).toBeNull();
    const events = customer.pullEvents();
    expect(events.map((e) => `${e.lifecycle}.${e.name}`)).toEqual(['CREATED.STATE']);
    expect(events[0]?.payload['state']).toMatchObject({ status: 'pending', auth0UserId: null });
  });

  it('activates a pending customer with its Auth0 id and records ACTIVATED', () => {
    const customer = pending();
    customer.activate('auth0|1', facts, T1);

    expect(customer.status).toBe(CustomerStatus.Active);
    expect(customer.auth0UserId).toBe('auth0|1');
    expect(customer.activatedAt).toEqual(T1);
    const events = customer.pullEvents();
    expect(events.map((e) => `${e.lifecycle}.${e.name}`)).toEqual([
      'UPDATED.STATE',
      'UPDATED.ACTIVATED',
    ]);
    expect(events[0]?.payload['changed']).toEqual(['status', 'auth0UserId', 'activatedAt']);
    expect(events[1]?.payload).toMatchObject({
      auth0UserId: 'auth0|1',
      connection: 'Username-Password-Authentication',
      occurredAt: T1.toISOString(),
    });
  });

  it('creates a customer active at once, with ACTIVATED in the CREATED lifecycle', () => {
    const customer = Customer.createActive(ID, email('g@x.io'), 'google-oauth2|7', facts, T1);

    expect(customer.status).toBe(CustomerStatus.Active);
    expect(customer.pullEvents().map((e) => `${e.lifecycle}.${e.name}`)).toEqual([
      'CREATED.STATE',
      'CREATED.ACTIVATED',
    ]);
  });

  it('restarts a pending registration with a new start time', () => {
    const customer = pending();
    customer.restartRegistration(T1);

    expect(customer.createdAt).toEqual(T1);
    expect(customer.pullEvents()[0]?.payload['changed']).toEqual(['createdAt']);
  });

  it('records a login: LOGGED_IN, the new email and email_verified; no state message when nothing changed', () => {
    const customer = Customer.createActive(ID, email('a@x.io'), 'auth0|1', facts, T0);
    customer.pullEvents();

    customer.recordLogin({ ...facts, eventId: 'e1', email: email('a@x.io'), emailVerified: false });
    expect(customer.pullEvents().map((e) => e.name)).toEqual(['LOGGED_IN']);

    customer.recordLogin({ ...facts, eventId: 'e2', email: email('n@x.io'), emailVerified: true });
    const events = customer.pullEvents();
    expect(customer.email).toBe('n@x.io');
    expect(customer.emailVerified).toBe(true);
    expect(events.map((e) => e.name)).toEqual(['STATE', 'LOGGED_IN']);
    expect(events[1]?.payload).toMatchObject({ eventId: 'e2', connection: facts.connection });
  });

  it('discards a pending customer with a DELETED state message', () => {
    const customer = pending();
    customer.discard();

    expect(customer.pullEvents().map((e) => `${e.lifecycle}.${e.name}`)).toEqual(['DELETED.STATE']);
  });

  it('displaces an unverified active customer with DELETED.STATE and DELETED.DISPLACED, no email in the event', () => {
    const customer = Customer.createActive(ID, email('a@x.io'), 'auth0|1', facts, T0);
    customer.pullEvents();

    customer.displace('google-oauth2|7');

    const events = customer.pullEvents();
    expect(events.map((e) => `${e.lifecycle}.${e.name}`)).toEqual([
      'DELETED.STATE',
      'DELETED.DISPLACED',
    ]);
    expect(events[1]?.payload).toMatchObject({ byAuth0UserId: 'google-oauth2|7' });
    expect(JSON.stringify(events[1]?.payload)).not.toContain('a@x.io');
  });

  it('never displaces a verified customer, a pending one or by its own account', () => {
    const verified = Customer.createActive(ID, email('a@x.io'), 'auth0|1', facts, T0);
    verified.recordLogin({ ...facts, eventId: 'e', email: email('a@x.io'), emailVerified: true });
    expect(() => verified.displace('auth0|2')).toThrow(/only an unverified/);
    const unverified = Customer.createActive(ID, email('a@x.io'), 'auth0|1', facts, T0);
    expect(() => unverified.displace('auth0|1')).toThrow(/only an unverified/);
    expect(() => pending().displace('auth0|2')).toThrow(/cannot be displaced/);
  });

  it('refuses transitions from the wrong state', () => {
    const active = Customer.createActive(ID, email('a@x.io'), 'auth0|1', facts, T0);
    expect(() => active.activate('auth0|2', facts, T1)).toThrow(/cannot activate/);
    expect(() => active.discard()).toThrow(/cannot discard/);
    expect(() => active.restartRegistration(T1)).toThrow(/cannot restart/);
    expect(() =>
      pending().recordLogin({
        ...facts,
        eventId: 'e',
        email: email('a@x.io'),
        emailVerified: true,
      }),
    ).toThrow(/cannot record a login/);
  });

  it('knows an abandoned registration by its start time', () => {
    expect(pending().isPendingSince(T1)).toBe(true);
    expect(pending().isPendingSince(T0)).toBe(false);
  });

  it('refuses to restore an active customer without an Auth0 id (the invariant)', () => {
    expect(() =>
      Customer.restore({
        id: ID,
        version: 1,
        email: 'a@x.io',
        status: CustomerStatus.Active,
        auth0UserId: null,
        emailVerified: false,
        createdAt: T0,
        activatedAt: T0,
      }),
    ).toThrow(/active must hold/);
  });
});
