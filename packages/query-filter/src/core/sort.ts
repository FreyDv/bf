// Sorting of a list query (QRY-23, QRY-24). Plain types and constants: the schema is built by the `zod` entry, the
// ORDER BY by the `drizzle` entry (ADR-014 item 13).

export const SORT_DIRECTIONS = Object.freeze(['asc', 'desc'] as const);

export type SortDirection = (typeof SORT_DIRECTIONS)[number];

/** One key of `sort`; `F` is the sortable allowlist of the query, which is not its filterable fields (QRY-23). */
export type SortKey<F extends string = string> = { field: F; direction: SortDirection };

/** What a query carries as `sort`: 1..3 keys, the primary key is appended by the read adapter (QRY-24). */
export type SortOf<F extends string = string> = SortKey<F>[];

/** QRY-23: at most three keys in `sort`. */
export const MAX_SORT_KEYS = 3;
