/** New UUIDs, as an input so tests are deterministic (DEP-6). */
export interface IdGenerator {
  next(): string;
}
