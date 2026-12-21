import { Inject, Injectable } from '@nestjs/common';
import { and, count, eq, isNull, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { DATABASE, type Database } from '@bf/database';
import { compile, compileSort } from '@bf/query-filter/drizzle';
import type {
  SpotReadPort,
  SpotSearch,
  SpotSearchItem,
  SpotSearchPage,
} from '../application/ports/spot-read.port.js';
import { SpotStatus } from '../domain/spot.types.js';
import { spotSearchBinding, spotSortBinding } from './search-spots.filter-binding.js';
import { spot, spotInstallation } from './spot.persistence-model.js';

const STATUSES = new Set<string>(Object.values(SpotStatus));

// The open installation joined for the name column of a row: one to one inside the module (QRY-11). An alias, so the
// EXISTS of the name filter keeps its own `spot_installation`.
const open = alias(spotInstallation, 'open_installation');

/**
 * The operator list (`spot.search`): `WHERE scope AND (filter)`, the scope outside the caller's filter for the rows and
 * the count alike (QRY-17); ORDER BY, LIMIT and OFFSET here, `compile` gives only the condition (QRY-26).
 */
@Injectable()
export class DrizzleSpotRead implements SpotReadPort {
  constructor(@Inject(DATABASE) private readonly database: Database) {}

  async search(search: SpotSearch): Promise<SpotSearchPage> {
    const conditions: SQL[] = [];
    if (search.ownerId !== null) conditions.push(eq(spot.ownerId, search.ownerId));
    if (search.filter !== undefined) conditions.push(compile(spotSearchBinding, search.filter));
    const where = conditions.length === 0 ? sql`true` : and(...conditions);

    const executor = this.database.executor;
    const rows = await executor
      .select({
        spotId: spot.id,
        status: spot.status,
        version: spot.version,
        ownerId: spot.ownerId,
        name: open.name,
      })
      .from(spot)
      .leftJoin(open, and(eq(open.spotId, spot.id), isNull(open.removedAt)))
      .where(where)
      .orderBy(...compileSort(spotSortBinding, search.sort))
      .limit(search.limit)
      .offset(search.offset);
    const items = rows.map((row): SpotSearchItem => {
      // VAL-4: a status the CHECK should have refused is a fault, not a row to show.
      if (!STATUSES.has(row.status))
        throw new Error(`spot ${row.spotId}: unknown status in the database`);
      return { ...row, status: row.status as SpotStatus };
    });
    if (!search.total) return { items };

    const [counted] = await executor.select({ total: count() }).from(spot).where(where);
    return { items, total: counted?.total ?? 0 };
  }
}
