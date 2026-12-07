// What the backend's modules inject by token (ADR-020): the database a repository or a read adapter writes and reads
// through. The ports of the command transaction are bound under the tokens of @bf/command-bus, which owns them.
export const DATABASE = Symbol('DATABASE');
