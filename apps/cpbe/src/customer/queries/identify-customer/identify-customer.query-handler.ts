import { Inject, Injectable } from '@nestjs/common';
import { QueryHandlerFor } from '@bf/command-bus';
import { ok, type QueryHandler, type Result } from '@bf/kernel';
import type { AccessTokenVerifier } from '../../application/ports/access-token.port.js';
import type { CustomerDirectory } from '../../application/ports/customer-directory.port.js';
import { ACCESS_TOKEN_VERIFIER, CUSTOMER_DIRECTORY } from '../../customer.tokens.js';
import { IdentifyCustomer } from './identify-customer.query.js';

/**
 * The customer id a valid token belongs to, or null - a token that proves nobody, or an account with no active customer
 * (ADR-031 items 31, 33). Null is a guest, not an error: a procedure that needs a customer refuses it itself.
 */
@Injectable()
@QueryHandlerFor(IdentifyCustomer)
export class IdentifyCustomerQueryHandler implements QueryHandler<IdentifyCustomer, string | null> {
  constructor(
    @Inject(ACCESS_TOKEN_VERIFIER) private readonly tokens: AccessTokenVerifier,
    @Inject(CUSTOMER_DIRECTORY) private readonly directory: CustomerDirectory,
  ) {}

  async execute(query: IdentifyCustomer): Promise<Result<string | null, never>> {
    const subject = await this.tokens.subjectOf(query.accessToken);
    return ok(subject === null ? null : await this.directory.activeIdOf(subject));
  }
}
