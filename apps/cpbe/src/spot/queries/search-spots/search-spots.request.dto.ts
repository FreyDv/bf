import { z } from 'zod';
import { toZod } from '@bf/query-filter/zod';
import { pageSchema, sortSchema } from '@bf/query-filter/zod';
import { spotSearchFilter } from './search-spots.filter-spec.js';

/** The input of `spot.search` (QRY-10, QRY-22): every key optional; sortable by status or creation time (QRY-23). */
export const SearchSpotsRequest = z.strictObject({
  filter: toZod(spotSearchFilter).optional(),
  sort: sortSchema(['status', 'createdAt']).optional(),
  page: pageSchema(),
});
export type SearchSpotsRequest = z.infer<typeof SearchSpotsRequest>;
