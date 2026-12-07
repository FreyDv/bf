import { createHash, timingSafeEqual } from 'node:crypto';
import {
  Inject,
  Injectable,
  UnauthorizedException,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import type { HookFailureResponse } from './dtos/auth0-hook-error.response.dto.js';
import { AUTH0_HOOK_SECRET } from './customer.tokens.js';

const digest = (value: string): Buffer => createHash('sha256').update(value).digest();

/**
 * Lets an Auth0 webhook through only with `Authorization: Bearer <CPBE_AUTH0_HOOK_SECRET>` (specs/customer-access,
 * Trust boundaries). Runs before the body is validated. Digests of equal length make the comparison constant-time
 * whatever the length of what was sent; the secret and the header never reach a log or a response.
 */
@Injectable()
export class Auth0HookGuard implements CanActivate {
  readonly #expected: Buffer;

  constructor(@Inject(AUTH0_HOOK_SECRET) secret: string) {
    this.#expected = digest(`Bearer ${secret}`);
  }

  canActivate(context: ExecutionContext): boolean {
    const header = context.switchToHttp().getRequest<{ headers: Record<string, unknown> }>()
      .headers['authorization'];
    if (typeof header !== 'string' || !timingSafeEqual(digest(header), this.#expected)) {
      const body: HookFailureResponse = { errorCode: 'UNAUTHORIZED' };
      throw new UnauthorizedException(body);
    }
    return true;
  }
}
