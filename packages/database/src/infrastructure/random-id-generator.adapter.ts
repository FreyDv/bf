import { randomUUID } from 'node:crypto';
import type { IdGenerator } from '@bf/kernel';

/** The IdGenerator port in production (DEP-6): random version-4 UUIDs. */
export class RandomIdGenerator implements IdGenerator {
  next(): string {
    return randomUUID();
  }
}
