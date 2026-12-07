// What the backend's modules inject by token (ADR-020): the ports of @bf/kernel bound to this package's adapters, and
// the connection a repository or a read adapter writes and reads through. Symbols, so no two providers collide.
export const DATABASE = Symbol('DATABASE');
export const TRANSACTION_MANAGER = Symbol('TRANSACTION_MANAGER');
export const DOMAIN_EVENT_RECORDER = Symbol('DOMAIN_EVENT_RECORDER');
export const CLOCK = Symbol('CLOCK');
export const ID_GENERATOR = Symbol('ID_GENERATOR');
