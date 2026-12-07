// The database of every backend (ADR-018, ADR-020): the module, its tokens, and the connection type a repository or a
// read adapter writes through.
export { DatabaseModule } from './database.module.js';
export {
  CLOCK,
  DATABASE,
  DOMAIN_EVENT_RECORDER,
  ID_GENERATOR,
  TRANSACTION_MANAGER,
} from './database.tokens.js';
export type { DatabaseConnection } from './infrastructure/database-connection.js';
export type { DatabaseExecutor } from './infrastructure/database-executor.js';
