import type { ArgumentsHost } from '@nestjs/common';
import { Logger, UnprocessableEntityException } from '@nestjs/common';
import { DrizzleQueryError } from 'drizzle-orm/errors';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Auth0HookExceptionFilter } from './auth0-hook.filter.js';

const host = () => {
  const response = { status: vi.fn(), json: vi.fn() };
  response.status.mockReturnValue(response);
  const argumentsHost = {
    switchToHttp: () => ({ getResponse: () => response }),
  } as unknown as ArgumentsHost;
  return { response, argumentsHost };
};

describe('Auth0HookExceptionFilter', () => {
  afterEach(() => vi.restoreAllMocks());

  it('answers 500 INTERNAL to a database error and logs its kind and SQLSTATE, never the query parameters', () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const pgError = Object.assign(
      new Error('duplicate key value violates unique constraint "customer_email_unique"'),
      { code: '23505', detail: 'Key (email)=(a@x.io) already exists.' },
    );
    const error = new DrizzleQueryError(
      'insert into "customer" ...',
      ['a@x.io', '203.0.113.7'],
      pgError,
    );
    const { response, argumentsHost } = host();

    new Auth0HookExceptionFilter().catch(error, argumentsHost);

    expect(response.status).toHaveBeenCalledWith(500);
    expect(response.json).toHaveBeenCalledWith({ errorCode: 'INTERNAL' });
    expect(logged).toHaveBeenCalledWith(
      'CUSTOMER.WEBHOOK_FAILED: DrizzleQueryError (SQLSTATE 23505)',
    );
    expect(JSON.stringify(logged.mock.calls)).not.toMatch(/a@x\.io|203\.0\.113\.7|insert into/);
  });

  it('logs a plain error by its kind only', () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    new Auth0HookExceptionFilter().catch(new TypeError('a@x.io'), host().argumentsHost);
    expect(logged).toHaveBeenCalledWith('CUSTOMER.WEBHOOK_FAILED: TypeError');
  });

  it('passes an HttpException through as it was built, without logging', () => {
    const logged = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const { response, argumentsHost } = host();
    const body = { errorCode: 'CUSTOMER.EMAIL_TAKEN', message: 'Этот email уже зарегистрирован.' };

    new Auth0HookExceptionFilter().catch(new UnprocessableEntityException(body), argumentsHost);

    expect(response.status).toHaveBeenCalledWith(422);
    expect(response.json).toHaveBeenCalledWith(body);
    expect(logged).not.toHaveBeenCalled();
  });
});
