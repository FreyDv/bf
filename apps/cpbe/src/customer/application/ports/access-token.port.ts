/**
 * Proves who sent a cpbe request (ADR-031 item 31): the Auth0 subject (`sub`) of a valid access token of cpfe, or null
 * when the token proves nobody - bad signature, another issuer or audience, expired. Keys that cannot be fetched throw
 * (ERR-3): an outage is not a guest.
 */
export interface AccessTokenVerifier {
  subjectOf(token: string): Promise<string | null>;
}
