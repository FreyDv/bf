import { describe, expect, it } from 'vitest';
import { auth0HookSecret } from './customer.module.js';

describe('auth0HookSecret', () => {
  it.each([{}, { CPBE_AUTH0_HOOK_SECRET: '' }, { CPBE_AUTH0_HOOK_SECRET: '  ' }])(
    'stops the start without a secret (%j)',
    (env) => {
      expect(() => auth0HookSecret(env)).toThrow(/CPBE_AUTH0_HOOK_SECRET is empty/);
    },
  );

  it('returns the secret as it is set', () => {
    expect(auth0HookSecret({ CPBE_AUTH0_HOOK_SECRET: 's3cret' })).toBe('s3cret');
  });
});
