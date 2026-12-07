import { describe, expect, it } from 'vitest';
import { Email } from './email.value-object.js';

describe('Email', () => {
  it('trims and lower-cases', () => {
    expect(Email.create('  A@X.Io ')._unsafeUnwrap().value).toBe('a@x.io');
  });

  it('gives the domain after @', () => {
    expect(Email.create('b@sub.spam.io')._unsafeUnwrap().domain).toBe('sub.spam.io');
  });

  it.each(['иван@mail.ru', 'user@пример.рф', 'a@xn--e1afmkfd.xn--p1ai', 'Иван@Пример.РФ'])(
    'accepts %j: Auth0 checks the format, Unicode and punycode pass',
    (raw) => {
      expect(Email.create(raw).isOk()).toBe(true);
    },
  );

  it.each([
    '',
    'a',
    'a@',
    '@b.c',
    'a@b',
    'a b@c.d',
    'a@b c.d',
    'a@b@c.d',
    'a@.b',
    'a@b.',
    'a@b..c',
    `${'a'.repeat(250)}@x.io`,
  ])('refuses %j with CUSTOMER.EMAIL_INVALID', (raw) => {
    expect(Email.create(raw)._unsafeUnwrapErr().code).toBe('CUSTOMER.EMAIL_INVALID');
  });

  it('accepts 254 characters', () => {
    expect(Email.create(`${'a'.repeat(249)}@x.io`).isOk()).toBe(true);
  });
});
