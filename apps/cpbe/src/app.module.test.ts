import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { configureApp } from '@bf/nest-bootstrap';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from './app.module.js';

// The backend starts with the shell; what the shell does is proved in @bf/nest-bootstrap, @bf/logging and @bf/health.
describe('AppModule', () => {
  let app: INestApplication;
  let origin: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApp(app);
    await app.listen(0, '127.0.0.1');
    origin = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers the liveness probe at /api/health', async () => {
    const response = await fetch(`${origin}/api/health`);
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  it('serves tRPC under /api/trpc: an unknown procedure is a tRPC NOT_FOUND error', async () => {
    const response = await fetch(`${origin}/api/trpc/x`);
    expect(response.status).toBe(404);
    const body = (await response.json()) as { error?: { data?: { code?: string } } };
    expect(body.error?.data?.code).toBe('NOT_FOUND');
  });

  it('serves spot: a guest, or a token that proves nobody, gets UNAUTHORIZED (ADR-031 item 31)', async () => {
    const input = encodeURIComponent(
      JSON.stringify({ spotId: '00000000-0000-4000-8000-000000000001' }),
    );
    for (const headers of [{}, { authorization: 'Bearer not-a-jwt' }]) {
      const response = await fetch(`${origin}/api/trpc/spot.get?input=${input}`, { headers });
      expect(response.status).toBe(401);
      const body = (await response.json()) as { error?: { data?: { code?: string } } };
      expect(body.error?.data?.code).toBe('UNAUTHORIZED');
    }
  });
});
