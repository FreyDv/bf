// What the backend's modules inject by token (ADR-016): the Logger port and the read-only request context of @bf/kernel.
// Symbols, so no two providers collide; the file imports nothing, so reading a token loads no library.
export const LOGGER = Symbol('LOGGER');
export const REQUEST_CONTEXT = Symbol('REQUEST_CONTEXT');
/** Binds the authenticated actor to the current request (ADR-031 item 12); only a driving adapter injects it. */
export const ACTOR_BINDING = Symbol('ACTOR_BINDING');
