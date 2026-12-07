import type { Clock } from '@bf/kernel';

/** The Clock port in production (DEP-6). */
export class SystemClock implements Clock {
  now(): Date {
    return new Date();
  }
}
