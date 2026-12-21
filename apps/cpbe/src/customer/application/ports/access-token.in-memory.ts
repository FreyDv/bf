import type { AccessTokenVerifier } from './access-token.port.js';

/** The in-memory double of AccessTokenVerifier (TST-5): a token is valid when a test registered it for a subject. */
export class InMemoryAccessTokenVerifier implements AccessTokenVerifier {
  readonly tokens = new Map<string, string>();

  subjectOf(token: string): Promise<string | null> {
    return Promise.resolve(this.tokens.get(token) ?? null);
  }
}
