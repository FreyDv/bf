import { describe, expect, it } from 'vitest';
import { InMemoryAccessTokenVerifier } from '../../application/ports/access-token.in-memory.js';
import { InMemoryCustomerDirectory } from '../../application/ports/customer-directory.in-memory.js';
import { IdentifyCustomer } from './identify-customer.query.js';
import { IdentifyCustomerQueryHandler } from './identify-customer.query-handler.js';

const CUSTOMER = '00000000-0000-4000-8000-000000000001';

const setup = () => {
  const tokens = new InMemoryAccessTokenVerifier();
  const directory = new InMemoryCustomerDirectory();
  const handler = new IdentifyCustomerQueryHandler(tokens, directory);
  return {
    tokens,
    directory,
    identify: (token: string) => handler.execute(new IdentifyCustomer(token)),
  };
};

describe('IdentifyCustomerQueryHandler', () => {
  it('maps a valid token to the active customer of its Auth0 account', async () => {
    const { tokens, directory, identify } = setup();
    tokens.tokens.set('t', 'google-oauth2|1');
    directory.active.set('google-oauth2|1', CUSTOMER);
    expect((await identify('t'))._unsafeUnwrap()).toBe(CUSTOMER);
  });

  it('is a guest when the token proves nobody', async () => {
    expect((await setup().identify('forged'))._unsafeUnwrap()).toBeNull();
  });

  it('is a guest when the account has no active customer', async () => {
    const { tokens, identify } = setup();
    tokens.tokens.set('t', 'auth0|2');
    expect((await identify('t'))._unsafeUnwrap()).toBeNull();
  });
});
