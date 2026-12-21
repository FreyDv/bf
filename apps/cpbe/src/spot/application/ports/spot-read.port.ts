import type { FilterOf } from '@bf/query-filter/core';
import type { SpotStatus } from '../../domain/spot.types.js';
import type { SpotSearchFilterSpec } from '../../queries/search-spots/search-spots.filter-spec.js';

/** The sortable columns of the root table (QRY-23); the primary key closes the order (QRY-24). */
export type SpotSortField = 'status' | 'createdAt';

export interface SpotSearch {
  /** The scope outside the caller's filter (QRY-17): the owner's plates, or null for every plate (administrator). */
  readonly ownerId: string | null;
  readonly filter?: FilterOf<SpotSearchFilterSpec>;
  readonly sort: readonly { readonly field: SpotSortField; readonly direction: 'asc' | 'desc' }[];
  readonly limit: number;
  readonly offset: number;
  readonly total: boolean;
}

export interface SpotSearchItem {
  readonly spotId: string;
  readonly status: SpotStatus;
  readonly version: number;
  readonly ownerId: string;
  /** The name on the card of the open installation; null without one. */
  readonly name: string | null;
}

export interface SpotSearchPage {
  readonly items: readonly SpotSearchItem[];
  readonly total?: number;
}

/** The read model of the operator's list (APP-10, QRY-8); the scope limits both the rows and the count. */
export interface SpotReadPort {
  search(search: SpotSearch): Promise<SpotSearchPage>;
}
