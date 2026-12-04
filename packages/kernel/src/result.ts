// The only place the repository imports neverthrow (ADR-013 item 10). The names are exactly what a module
// needs today; a name added later is not a breaking change.
export { err, ok } from 'neverthrow';
export type { Err, Ok, Result } from 'neverthrow';
