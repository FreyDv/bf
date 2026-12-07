import type { IdGenerator } from '../id-generator.port.js';

/** The in-memory double of the IdGenerator port (TST-5): valid version-4 UUIDs numbered 1, 2, 3, ... */
export class SequentialIdGenerator implements IdGenerator {
  #next = 1;

  next(): string {
    const n = (this.#next++).toString(16).padStart(12, '0');
    return `00000000-0000-4000-8000-${n}`;
  }
}
