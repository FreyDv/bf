// Pagination of a list query (QRY-25): `offset`/`limit` with ceilings that a query may only tighten. The schema is
// built by the `zod` entry; LIMIT and OFFSET are applied by the module's read adapter (ADR-014 item 13).

export interface PageLimits {
  /** The largest `limit` a request may ask for. */
  readonly maxLimit: number;
  /** The largest `offset`: a deep offset costs a scan of every row before it (ADR-014, Consequences). */
  readonly maxOffset: number;
}

export const DEFAULT_PAGE_LIMITS: PageLimits = Object.freeze({ maxLimit: 100, maxOffset: 10_000 });

/** `limit` when the request names none; a query whose `maxLimit` is lower gets that instead. */
export const DEFAULT_PAGE_SIZE = 20;

/** The parsed `page` a query carries: every key is filled, `total` asks for a COUNT (QRY-25). */
export type Page = { limit: number; offset: number; total: boolean };

const LOWEST: Readonly<Record<keyof PageLimits, number>> = { maxLimit: 1, maxOffset: 0 };

/** A query tightens the ceilings and never loosens them (QRY-25): a larger value throws when the schema is built. */
export function resolvePageLimits(overrides: Partial<PageLimits> = {}): PageLimits {
  const resolved: Record<string, number> = { ...DEFAULT_PAGE_LIMITS };
  for (const [name, value] of Object.entries(overrides)) {
    const max = DEFAULT_PAGE_LIMITS[name as keyof PageLimits] as number | undefined;
    if (max === undefined) {
      throw new RangeError(`unknown page limit ${name}`);
    }
    if (value === undefined) continue;
    const min = LOWEST[name as keyof PageLimits];
    if (!Number.isInteger(value) || value < min || value > max) {
      throw new RangeError(
        `page limit ${name} must be an integer from ${min} to ${max}, got ${value}`,
      );
    }
    resolved[name] = value;
  }
  return Object.freeze(resolved) as unknown as PageLimits;
}
