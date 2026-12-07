import type { NodePgQueryResultHKT } from 'drizzle-orm/node-postgres';
import type { PgDatabase } from 'drizzle-orm/pg-core';

/** A Drizzle database or the transaction of the current command; repositories and read adapters use either alike. */
export type DatabaseExecutor = PgDatabase<NodePgQueryResultHKT>;
