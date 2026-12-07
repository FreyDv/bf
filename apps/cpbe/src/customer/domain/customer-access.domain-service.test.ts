import { describe, expect, it } from 'vitest';
import {
  abandonedRegistrationCutoff,
  accessEventCutoff,
  checkEmailEligibility,
  displaceUnverifiedHolder,
  resolveActivation,
  takeOverEmail,
} from './customer-access.domain-service.js';
import { Customer } from './customer.aggregate.js';
import { CustomerStatus, type BlocklistEntry } from './customer.types.js';
import { Email } from './value-objects/email.value-object.js';

const T0 = new Date('2026-12-06T10:00:00.000Z');
const T1 = new Date('2026-12-06T11:00:00.000Z');
const email = (raw: string) => Email.create(raw)._unsafeUnwrap();
const facts = { connection: 'google-oauth2', occurredAt: T1 };
const active = (raw: string, sub: string) =>
  Customer.createActive('00000000-0000-4000-8000-0000000000a1', email(raw), sub, facts, T0);
const pending = (raw: string) =>
  Customer.startRegistration('00000000-0000-4000-8000-0000000000a2', email(raw), T0);

describe('checkEmailEligibility', () => {
  const blocklist: BlocklistEntry[] = [
    { kind: 'domain', value: 'spam.io' },
    { kind: 'address', value: 'c@x.io' },
  ];

  it('blocks a listed domain as a whole, not its subdomains', () => {
    expect(
      checkEmailEligibility(email('b@spam.io'), blocklist, null, null)._unsafeUnwrapErr().code,
    ).toBe('CUSTOMER.EMAIL_BLOCKED');
    expect(checkEmailEligibility(email('b@sub.spam.io'), blocklist, null, null).isOk()).toBe(true);
  });

  it('blocks a listed address', () => {
    expect(
      checkEmailEligibility(email('c@x.io'), blocklist, null, null)._unsafeUnwrapErr().code,
    ).toBe('CUSTOMER.EMAIL_BLOCKED');
  });

  it('checks the stop list before the holder', () => {
    expect(
      checkEmailEligibility(
        email('c@x.io'),
        blocklist,
        active('c@x.io', 'auth0|1'),
        null,
      )._unsafeUnwrapErr().code,
    ).toBe('CUSTOMER.EMAIL_BLOCKED');
  });

  it('refuses an email another active customer holds; its own Auth0 id and a pending holder pass', () => {
    const holder = active('a@x.io', 'auth0|1');
    expect(checkEmailEligibility(email('a@x.io'), [], holder, null)._unsafeUnwrapErr().code).toBe(
      'CUSTOMER.EMAIL_TAKEN',
    );
    expect(checkEmailEligibility(email('a@x.io'), [], holder, 'auth0|1').isOk()).toBe(true);
    expect(checkEmailEligibility(email('a@x.io'), [], pending('a@x.io'), null).isOk()).toBe(true);
  });
});

describe('resolveActivation', () => {
  const request = (raw: string, sub: string) => ({
    auth0UserId: sub,
    email: email(raw),
    facts,
    now: T1,
    newId: '00000000-0000-4000-8000-0000000000a9',
  });

  it('returns the customer of the Auth0 id unchanged', () => {
    const customer = active('a@x.io', 'auth0|1');
    const result = resolveActivation(
      request('a@x.io', 'auth0|1'),
      customer,
      null,
      [],
    )._unsafeUnwrap();
    expect(result).toEqual({ customer, activated: false });
  });

  it('activates the pending customer of the email without checking the stop list again', () => {
    const customer = pending('a@x.io');
    const result = resolveActivation(request('a@x.io', 'auth0|1'), null, customer, [
      { kind: 'domain', value: 'x.io' },
    ])._unsafeUnwrap();
    expect(result.activated).toBe(true);
    expect(result.customer.status).toBe(CustomerStatus.Active);
    expect(result.customer.auth0UserId).toBe('auth0|1');
  });

  it('creates an active customer when nothing is stored, after the checks', () => {
    const result = resolveActivation(
      request('g@x.io', 'google-oauth2|7'),
      null,
      null,
      [],
    )._unsafeUnwrap();
    expect(result.activated).toBe(true);
    expect(result.customer.id).toBe('00000000-0000-4000-8000-0000000000a9');
    expect(
      resolveActivation(request('g@x.io', 'google-oauth2|7'), null, null, [
        { kind: 'domain', value: 'x.io' },
      ])._unsafeUnwrapErr().code,
    ).toBe('CUSTOMER.EMAIL_BLOCKED');
  });

  it('refuses when another active customer holds the email', () => {
    expect(
      resolveActivation(
        request('a@x.io', 'google-oauth2|7'),
        null,
        active('a@x.io', 'auth0|1'),
        [],
      )._unsafeUnwrapErr().code,
    ).toBe('CUSTOMER.EMAIL_TAKEN');
  });
});

describe('takeOverEmail', () => {
  const customer = () => active('a@x.io', 'auth0|1');

  it('takes a free email', () => {
    expect(takeOverEmail(customer(), email('n@x.io'), null)._unsafeUnwrap()).toBeNull();
  });

  it('refuses an email another active customer holds', () => {
    const other = Customer.createActive(
      '00000000-0000-4000-8000-0000000000b1',
      email('n@x.io'),
      'auth0|2',
      facts,
      T0,
    );
    expect(takeOverEmail(customer(), email('n@x.io'), other)._unsafeUnwrapErr().code).toBe(
      'CUSTOMER.EMAIL_TAKEN',
    );
  });

  it('discards a pending registration of the email and hands it back for saving', () => {
    const holder = pending('n@x.io');
    holder.pullEvents();
    const discarded = takeOverEmail(customer(), email('n@x.io'), holder)._unsafeUnwrap();
    expect(discarded).toBe(holder);
    expect(holder.pullEvents().map((e) => `${e.lifecycle}.${e.name}`)).toEqual(['DELETED.STATE']);
  });
});

describe('cutoffs', () => {
  const now = new Date('2026-12-07T00:00:00.000Z');

  it('keeps access events for 365 days and pending registrations for 24 hours', () => {
    expect(accessEventCutoff(now).toISOString()).toBe('2025-12-07T00:00:00.000Z');
    expect(abandonedRegistrationCutoff(now).toISOString()).toBe('2026-12-06T00:00:00.000Z');
  });
});

describe('displaceUnverifiedHolder', () => {
  const verifiedHolder = () => {
    const holder = active('a@x.io', 'auth0|1');
    holder.recordLogin({ ...facts, eventId: 'e', email: email('a@x.io'), emailVerified: true });
    return holder;
  };

  it('displaces an unverified active holder of another account when the login brings a verified email', () => {
    const holder = active('a@x.io', 'auth0|1');
    expect(displaceUnverifiedHolder(holder, 'google-oauth2|7', true)).toBe(holder);
    expect(holder.isDeleted).toBe(true);
  });

  it('leaves a verified holder, an unverified login, a pending holder and the own account alone', () => {
    expect(displaceUnverifiedHolder(verifiedHolder(), 'google-oauth2|7', true)).toBeNull();
    expect(
      displaceUnverifiedHolder(active('a@x.io', 'auth0|1'), 'google-oauth2|7', false),
    ).toBeNull();
    expect(displaceUnverifiedHolder(pending('a@x.io'), 'google-oauth2|7', true)).toBeNull();
    expect(displaceUnverifiedHolder(active('a@x.io', 'auth0|1'), 'auth0|1', true)).toBeNull();
    expect(displaceUnverifiedHolder(null, 'auth0|1', true)).toBeNull();
  });
});
