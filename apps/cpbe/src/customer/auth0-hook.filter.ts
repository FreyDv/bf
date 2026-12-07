import {
  Catch,
  HttpException,
  Logger,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import type { HookFailureResponse } from './dtos/auth0-hook-error.response.dto.js';

interface HttpResponse {
  status(code: number): HttpResponse;
  json(body: unknown): void;
}

/**
 * The answer of an Auth0 webhook to anything thrown (ERR-4): an HttpException as it was built (401, 400, 422), anything
 * else 500 `INTERNAL`, logged by its kind only - a database error can quote a row (an email, an IP), so neither its
 * message nor its fields are written (ERR-6). Nest's Logger forwards to the pino logger the shell installs (ADR-016
 * item 19); the LOGGER token is not reachable from a module (DEP-5 in .dependency-cruiser.mjs, see docs/backlog.md).
 */
@Catch()
export class Auth0HookExceptionFilter implements ExceptionFilter {
  readonly #logger = new Logger('customer');

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    if (exception instanceof HttpException) {
      response.status(exception.getStatus()).json(exception.getResponse());
      return;
    }
    const kind = exception instanceof Error ? exception.name : typeof exception;
    const sqlState = (exception as { code?: unknown } | null)?.code;
    this.#logger.error(
      `CUSTOMER.WEBHOOK_FAILED: ${kind}${typeof sqlState === 'string' ? ` (SQLSTATE ${sqlState})` : ''}`,
    );
    const body: HookFailureResponse = { errorCode: 'INTERNAL' };
    response.status(500).json(body);
  }
}
