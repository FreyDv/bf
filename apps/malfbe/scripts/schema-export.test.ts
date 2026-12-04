import { describe, expect, it } from 'vitest';
import { idempotentSchemas } from './schema-export.ts';

describe('idempotentSchemas', () => {
  it('makes a CREATE SCHEMA statement safe on a database where the schema exists', () => {
    expect(idempotentSchemas('CREATE SCHEMA "app";\n\nCREATE TABLE "app"."deo" ();')).toBe(
      'CREATE SCHEMA IF NOT EXISTS "app";\n\nCREATE TABLE "app"."deo" ();',
    );
  });

  it('leaves other statements alone', () => {
    const sql = 'CREATE TABLE "app"."x" ("note" text DEFAULT \'CREATE SCHEMA "y";\');';
    expect(idempotentSchemas(sql)).toBe(sql);
  });
});
