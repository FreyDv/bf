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
 * else 500 `INTERNAL`, logged by its kind and SQLSTATE only - a database error quotes the query parameters (an email, an IP), so
 * neither its message nor its fields are written (ERR-6). Through Nest's Logger, which forwards to the pino logger
 * of the shell: a business module does not take the LOGGER token (ADR-016 item 20).
 */
/**
 * The kind of a failure and its SQLSTATE, nothing else: Drizzle 0.45 wraps a database error in DrizzleQueryError (name
 * `Error`, the query and its parameters in the message, the pg error with its `code` in `cause`).
 */
function failureKind(exception: unknown): string {
  const kind =
    exception instanceof Error ? exception.constructor.name || exception.name : typeof exception;
  const own = (exception as { code?: unknown } | null)?.code;
  const cause = (exception as { cause?: { code?: unknown } } | null)?.cause?.code;
  const sqlState = typeof own === 'string' ? own : typeof cause === 'string' ? cause : null;
  return sqlState === null ? kind : `${kind} (SQLSTATE ${sqlState})`;
}

@Catch()
export class Auth0HookExceptionFilter implements ExceptionFilter {
  readonly #logger = new Logger('customer');

  catch(exception: unknown, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<HttpResponse>();
    if (exception instanceof HttpException) {
      response.status(exception.getStatus()).json(exception.getResponse());
      return;
    }
    this.#logger.error(`CUSTOMER.WEBHOOK_FAILED: ${failureKind(exception)}`);
    const body: HookFailureResponse = { errorCode: 'INTERNAL' };
    response.status(500).json(body);
  }
}
