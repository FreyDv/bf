import { z } from 'zod';
import { MAX_SORT_KEYS, SORT_DIRECTIONS } from '../core/index.js';

/**
 * The `sort` key of a list request (QRY-22, QRY-23): 1..3 strict `{ field, direction }`, `field` only from the
 * sortable allowlist given here. Sortable is not filterable: the list is the query's own, of root-table columns.
 * The primary key is not asked for: the read adapter appends it (QRY-24).
 */
export function sortSchema<const F extends readonly [string, ...string[]]>(fields: F) {
  if (fields.length === 0)
    throw new TypeError('sortSchema: at least one sortable field is required');
  return z
    .array(
      z.strictObject({
        field: z.enum(fields as unknown as readonly [F[number], ...F[number][]]),
        direction: z.enum(SORT_DIRECTIONS),
      }),
    )
    .min(1)
    .max(MAX_SORT_KEYS);
}
