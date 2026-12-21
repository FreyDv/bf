// compileSort(binding, sort): the ORDER BY of a list query (QRY-23, QRY-24). A column comes only from the binding,
// never from a request (QRY-15); the direction is one of two fixed keywords. LIMIT and OFFSET stay with the read
// adapter (ADR-014 item 13).
import { Column, type SQL, is, sql } from 'drizzle-orm';
import type { AnyColumn } from 'drizzle-orm';
import { MAX_SORT_KEYS, type SortKey } from '../core/index.js';

/**
 * The sortable allowlist of one query mapped to columns of its root table (QRY-23), and the primary key that makes
 * the order total (QRY-24). Exhaustive by type, like a filter binding: a sortable field without a column does not
 * compile.
 */
export interface SortBinding<F extends string = string> {
  readonly columns: { readonly [K in F]: AnyColumn };
  readonly primaryKey: AnyColumn;
}

const DIRECTION = { asc: sql`asc nulls last`, desc: sql`desc nulls last` } as const;

const at = (index: number): string => `sort.${index}`;

/**
 * The ORDER BY list, spread into `.orderBy(...compileSort(binding, query.sort))`. NULL sorts last in both
 * directions and the primary key `asc` is always the last key, so the order is total and pages do not overlap
 * (QRY-24); without `sort` the order is the primary key alone. A sort that `sortSchema` would have rejected is a
 * programming error (ERR-3): a field outside the binding or a wrong direction is a `TypeError`, more than three
 * keys a `RangeError`.
 */
export function compileSort<F extends string>(
  binding: SortBinding<F>,
  sort?: readonly SortKey<NoInfer<F>>[],
): SQL[] {
  const keys = sort ?? [];
  if (keys.length > MAX_SORT_KEYS) {
    throw new RangeError(`sort has more than ${MAX_SORT_KEYS} keys`);
  }
  if (!is(binding.primaryKey, Column)) {
    throw new TypeError('compileSort: the primary key needs a column');
  }
  const columns = binding.columns as Readonly<Record<string, unknown>>;
  const order = keys.map(({ field, direction }, index): SQL => {
    const column = Object.hasOwn(columns, field) ? columns[field] : undefined;
    if (!is(column, Column)) {
      throw new TypeError(`${at(index)}: ${JSON.stringify(field)} is not a sortable field`);
    }
    if (direction !== 'asc' && direction !== 'desc') {
      throw new TypeError(`${at(index)}: the direction is asc or desc`);
    }
    return sql`${column} ${DIRECTION[direction]}`;
  });
  order.push(sql`${binding.primaryKey} asc`);
  return order;
}
