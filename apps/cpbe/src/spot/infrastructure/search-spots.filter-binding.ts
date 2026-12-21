import { and, eq, isNull } from 'drizzle-orm';
import { defineBinding, related, type SortBinding } from '@bf/query-filter/drizzle';
import type { SpotSortField } from '../application/ports/spot-read.port.js';
import {
  spotInstallationFilter,
  spotSearchFilter,
} from '../queries/search-spots/search-spots.filter-spec.js';
import { spot, spotInstallation } from './spot.persistence-model.js';

/**
 * Field -> column of `spot.search` (QRY-15). The installation relation reaches only the open installation, through the
 * indexed `spot_id` (QRY-11): a name of an earlier place never matches.
 */
export const spotSearchBinding = defineBinding(spotSearchFilter, {
  ownerId: spot.ownerId,
  status: spot.status,
  installation: related(
    spotInstallation,
    and(eq(spotInstallation.spotId, spot.id), isNull(spotInstallation.removedAt))!,
    defineBinding(spotInstallationFilter, { name: spotInstallation.name }),
  ),
});

/** The sortable columns of the root table, closed by the primary key (QRY-23, QRY-24). */
export const spotSortBinding: SortBinding<SpotSortField> = {
  columns: { status: spot.status, createdAt: spot.createdAt },
  primaryKey: spot.id,
};
