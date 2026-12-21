import { Query } from '@bf/kernel';
import type { FilterOf } from '@bf/query-filter/core';
import type { SpotSearchPage, SpotSortField } from '../../application/ports/spot-read.port.js';
import type { SpotSearchFilterSpec } from './search-spots.filter-spec.js';

/** The operator's list (`spot.search`), parsed into primitives (QRY-8). */
export class SearchSpots extends Query<SpotSearchPage> {
  constructor(
    readonly actorId: string,
    readonly filter: FilterOf<SpotSearchFilterSpec> | undefined,
    readonly sort: readonly { readonly field: SpotSortField; readonly direction: 'asc' | 'desc' }[],
    readonly page: { readonly limit: number; readonly offset: number; readonly total: boolean },
  ) {
    super();
  }
}
