import type { IncomingMessage } from 'node:http';
import { Injectable } from '@nestjs/common';
import type { ContextOptions, TRPCContext } from 'nestjs-trpc';
import { QueryBus } from '@bf/command-bus';
import { IdentifyCustomer } from './queries/identify-customer/identify-customer.query.js';

/** What every tRPC procedure of cpbe finds in its context: the verified customer, or null for a guest. */
export interface ActorContextValue extends Record<string, unknown> {
  readonly actorId: string | null;
  /** Where the identity came from, for the request context the shell binds (ADR-031 item 12). */
  readonly actorSource: 'auth0' | null;
}

const BEARER = /^Bearer\s+(\S+)$/i;
const GUEST: ActorContextValue = { actorId: null, actorSource: null };

/**
 * The tRPC context of cpbe (ADR-031 items 12, 31), a driving adapter: it reads the bearer token cpfe's server sends
 * and asks the customer module who it is; the shell binds the answer to the request (ShellModule.forRoot), so logs and
 * command metadata carry it. The identity never comes from a request body (specs/spot-lifecycle, Trust boundaries); a
 * missing or invalid token is a guest, and each procedure decides whether a guest may call it.
 */
@Injectable()
export class ActorContext implements TRPCContext {
  constructor(private readonly queries: QueryBus) {}

  async create(options: ContextOptions): Promise<ActorContextValue> {
    const header = (options.req as IncomingMessage).headers.authorization;
    const token = typeof header === 'string' ? BEARER.exec(header.trim())?.[1] : undefined;
    if (token === undefined) return GUEST;
    const result = await this.queries.execute<string | null>(new IdentifyCustomer(token));
    const actorId = result._unsafeUnwrap();
    return actorId === null ? GUEST : { actorId, actorSource: 'auth0' };
  }
}
