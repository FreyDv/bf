// The ports the command pipeline runs on (ADR-020), by token: the bus owns them and binds the clock and the ids
// itself; @bf/database binds the transaction manager and the recorder. Symbols, so no two providers collide.
export const TRANSACTION_MANAGER = Symbol('TRANSACTION_MANAGER');
export const DOMAIN_EVENT_RECORDER = Symbol('DOMAIN_EVENT_RECORDER');
export const CLOCK = Symbol('CLOCK');
export const ID_GENERATOR = Symbol('ID_GENERATOR');
