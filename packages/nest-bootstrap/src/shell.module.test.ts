import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { CommandBus, CommandMetadataFactory, QueryBus, TRANSACTION_MANAGER } from '@bf/command-bus';
import { DATABASE } from '@bf/database';
import { ShellModule } from './shell.module.js';
import { configureApp } from './configure-app.js';

describe('ShellModule', () => {
  let app: INestApplication;
  let origin: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ShellModule.forRoot()],
    }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    origin = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  // ADR-027: Traefik sends /api to the backend without stripping it, so tRPC answers under /api/trpc and nowhere else.
  it('serves tRPC under /api/trpc: an unknown procedure is a tRPC NOT_FOUND error', async () => {
    const response = await fetch(`${origin}/api/trpc/x`);
    expect(response.status).toBe(404);
    const body = (await response.json()) as { error?: { data?: { code?: string } } };
    expect(body.error?.data?.code).toBe('NOT_FOUND');
  });

  it('echoes a correlation id on every response, tRPC included', async () => {
    const response = await fetch(`${origin}/api/trpc/x`);
    expect(response.headers.get('x-request-id')).toMatch(/^[0-9a-f-]{36}$/);
  });

  // ADR-026: the probe of @bf/health under the prefix set here, and nowhere else (ADR-027).
  it('serves the liveness probe at /api/health only', async () => {
    const response = await fetch(`${origin}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
    expect((await fetch(`${origin}/health`)).status).toBe(404);
  });

  it('does not serve tRPC under /trpc', async () => {
    const response = await fetch(`${origin}/trpc/x`);
    expect(response.status).toBe(404);
    // Express's own 404 page, or Nest's JSON: either way not a tRPC error.
    expect(await response.text()).not.toContain('"NOT_FOUND"');
  });

  // ADR-020: every business module finds the bus and the transaction ports in the shell; the pool is not opened until
  // a command or a query uses it, so this test runs without a database.
  it('provides the command bus, the query bus and the database ports', () => {
    expect(app.get(CommandBus)).toBeInstanceOf(CommandBus);
    expect(app.get(QueryBus)).toBeInstanceOf(QueryBus);
    expect(app.get(CommandMetadataFactory)).toBeInstanceOf(CommandMetadataFactory);
    expect(app.get(TRANSACTION_MANAGER)).toBeDefined();
    expect(app.get(DATABASE)).toBeDefined();
  });
});
