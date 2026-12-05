// Internal to the logging package: where records go (a token, so a test reads them instead of stdout) and the one pino
// instance. The backend's modules inject LOGGER and REQUEST_CONTEXT from the package entry.
export const LOG_DESTINATION = Symbol('LOG_DESTINATION');
export const PINO = Symbol('PINO');
