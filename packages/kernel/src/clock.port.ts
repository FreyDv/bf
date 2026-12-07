/** The current time, as an input so tests are deterministic (DEP-6). */
export interface Clock {
  now(): Date;
}
