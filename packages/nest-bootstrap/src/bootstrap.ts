import type { INestApplication, Type } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { configureApp } from './configure-app.js';

/** The entry point of a backend: its root module, configured as every backend is, listening on PORT (default 3000). */
export async function bootstrap(rootModule: Type<unknown>): Promise<INestApplication> {
  // bufferLogs: what Nest logs before configureApp installs the pino logger is kept and written through it, as JSON.
  const app = await NestFactory.create(rootModule, { bufferLogs: true });
  configureApp(app);
  await app.listen(Number(process.env['PORT'] ?? 3000));
  return app;
}
