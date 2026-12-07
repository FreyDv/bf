import type { Clock } from '../clock.port.js';

/** The in-memory double of the Clock port (TST-5): a time the test sets and moves. */
export class FixedClock implements Clock {
  #now: Date;

  constructor(now: Date = new Date('2026-01-01T00:00:00.000Z')) {
    this.#now = now;
  }

  now(): Date {
    return new Date(this.#now.getTime());
  }

  set(now: Date): void {
    this.#now = now;
  }

  advance(milliseconds: number): void {
    this.#now = new Date(this.#now.getTime() + milliseconds);
  }
}
