import type { CustomerDirectory } from './customer-directory.port.js';

/** The in-memory double of CustomerDirectory (TST-5): Auth0 account -> active customer id. */
export class InMemoryCustomerDirectory implements CustomerDirectory {
  readonly active = new Map<string, string>();

  activeIdOf(auth0UserId: string): Promise<string | null> {
    return Promise.resolve(this.active.get(auth0UserId) ?? null);
  }
}
