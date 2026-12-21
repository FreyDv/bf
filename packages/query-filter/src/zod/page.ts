import { z } from 'zod';
import { DEFAULT_PAGE_SIZE, type PageLimits, resolvePageLimits } from '../core/index.js';

export interface PageSchemaOptions {
  /** QRY-25: a query may only tighten the ceilings; a larger value throws when the schema is built. */
  readonly limits?: Partial<PageLimits>;
}

/**
 * The `page` key of a list request (QRY-22, QRY-25): strict `{ limit?, offset?, total? }`, parsed into a full
 * `Page`. Put it in the request as it is, `page: pageSchema()`, not `.optional()`: a request without `page` still
 * parses to the defaults, so the read adapter never sees an unbounded list.
 */
export function pageSchema(options: PageSchemaOptions = {}) {
  const { maxLimit, maxOffset } = resolvePageLimits(options.limits);
  return z
    .strictObject({
      limit: z.int().min(1).max(maxLimit).default(Math.min(DEFAULT_PAGE_SIZE, maxLimit)),
      offset: z.int().min(0).max(maxOffset).default(0),
      total: z.boolean().default(false),
    })
    .prefault({});
}
