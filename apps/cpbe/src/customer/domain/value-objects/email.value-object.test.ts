import { describe, expect, it } from 'vitest';
import { Email } from './email.value-object.js';

describe('Email', () => {
  it('trims and lower-cases', () => {
    expect(Email.create('  A@X.Io ')._unsafeUnwrap().value).toBe('a@x.io');
  });

  it('gives the domain after @', () => {
    expect(Email.create('b@sub.spam.io')._unsafeUnwrap().domain).toBe('sub.spam.io');
  });

  it.each(['', 'a', '@x.io', 'a@', 'a@b@c', `${'a'.repeat(250)}@x.io`])(
    'refuses %j with CUSTOMER.EMAIL_INVALID',
    (raw) => {
      expect(Email.create(raw)._unsafeUnwrapErr().code).toBe('CUSTOMER.EMAIL_INVALID');
    },
  );

  it('accepts 254 characters', () => {
    expect(Email.create(`${'a'.repeat(249)}@x.io`).isOk()).toBe(true);
  });
});
