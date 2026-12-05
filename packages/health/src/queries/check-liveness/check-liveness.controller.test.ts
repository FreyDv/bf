import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { HealthModule } from '../../health.module.js';

// The prefix configureApp of @bf/nest-bootstrap sets; the shell's own test proves the route through the real one.
const PREFIX = 'api';

describe('GET /api/health', () => {
  let app: INestApplication;
  let origin: string;

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [HealthModule] }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix(PREFIX);
    await app.listen(0, '127.0.0.1');
    origin = await app.getUrl();
  });

  afterAll(async () => {
    await app.close();
  });

  it('answers 200 with {"status":"ok"} and nothing else', async () => {
    const response = await fetch(`${origin}/api/health`);

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok' });
  });

  // ADR-027: only /api reaches the backend, so the route exists under the prefix and nowhere else.
  it('does not answer without the /api prefix', async () => {
    const response = await fetch(`${origin}/health`);

    expect(response.status).toBe(404);
  });
});
