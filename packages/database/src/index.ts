// The database of every backend (ADR-018, ADR-020): the module, the DATABASE token, and the type a repository or a read
// adapter writes and reads through. The tokens of the transaction ports are exported by @bf/command-bus.
export { DatabaseModule } from './database.module.js';
export { DATABASE } from './database.tokens.js';
export type { Database } from './infrastructure/database-connection.js';
export type { DatabaseExecutor } from './infrastructure/database-executor.js';
